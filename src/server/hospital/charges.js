import "server-only";
// The charge engine shared by every clinical module and the finance screens.
//
// A clinical event posts a Charge: the payer's price, split into the payer's
// share (claimable) and the patient's share (invoiced). Charges are never
// edited in place — a cancelled order reverses them and the reversal is kept.
import { asList, writeAudit } from "@/server/hospital/access";

const LAGOS = "Africa/Lagos";

export const lagosDay = (iso = new Date().toISOString()) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: LAGOS });

export const safePatient = (patient) => ({
  id: patient.id,
  mrn: patient.mrn || "",
  name: [patient.given_name, patient.family_name].filter(Boolean).join(" "),
  sex: patient.sex || "",
  birth_date: patient.birth_date || "",
  phone: patient.phone || "",
  payer_type: patient.payer_type || "self_pay",
  hmo_name: patient.hmo_name || "",
  hmo_member_number: patient.hmo_member_number || "",
});

export async function nextInvoiceNumber(db, tenantId) {
  const count = await db.Invoice.count({ tenant_id: tenantId });
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return `INV-${stamp}-${String(count + 1).padStart(4, "0")}`;
}

// Sequential per branch. A receipt number is never reused, even after a void.
export async function nextReceiptNumber(db, tenantId, branchId, prefix = "RCP") {
  const count = await db.Payment.count({
    tenant_id: tenantId,
    branch_id: branchId || "",
  });
  return `${prefix}-${String(count + 1).padStart(6, "0")}`;
}

// ---------------------------------------------------------------------------
// Seed: price lists per payer, and a starting service catalogue
// ---------------------------------------------------------------------------

const SEED_TARIFF = [
  { code: "CONS-GOPD", name: "Consultation — General outpatient", category: "consultation", price_kobo: 500000 },
  { code: "CONS-FU", name: "Consultation — Follow-up", category: "consultation", price_kobo: 300000 },
  { code: "PROC-DRESS", name: "Wound dressing — small", category: "procedure", price_kobo: 400000 },
  { code: "PROC-IV", name: "IV infusion (per session)", category: "procedure", price_kobo: 600000 },
];

const SEED_LISTS = [
  { name: "Self pay", payer_key: "self_pay", payer_name: "", coverage_percent: 0 },
  { name: "HMO (default)", payer_key: "hmo", payer_name: "", coverage_percent: 80 },
  { name: "Corporate (default)", payer_key: "corporate", payer_name: "", coverage_percent: 90 },
];

export async function ensureBillingSeed(db, staff) {
  const tenantId = staff.tenant_id;
  const [lists, tariff] = await Promise.all([
    db.PriceList.filter({ tenant_id: tenantId }, { limit: 20 }),
    db.TariffItem.filter({ tenant_id: tenantId }, { limit: 1 }),
  ]);
  const listRows = asList(lists);
  const created = [];
  if (!listRows.length) {
    const rows = await db.PriceList.bulkCreate(
      SEED_LISTS.map((l) => ({
        ...l,
        tenant_id: tenantId,
        effective_from: lagosDay(),
        status: "active",
        updated_by_name: staff.full_name,
      })),
    );
    created.push(...asList(rows));
  }
  if (!asList(tariff).length) {
    await db.TariffItem.bulkCreate(
      SEED_TARIFF.map((t) => ({
        ...t,
        tenant_id: tenantId,
        branch_id: "",
        currency: "NGN",
        require_prepayment: false,
        is_active: true,
        note: "Seeded — set the facility's own price",
        updated_by_name: staff.full_name,
      })),
    );
  }
  return created.length ? created : listRows;
}

// ---------------------------------------------------------------------------
// Pricing: the payer's list wins, then the service's own price, then tariff
// ---------------------------------------------------------------------------

async function activeLists(db, tenantId) {
  return asList(
    await db.PriceList.filter({ tenant_id: tenantId, status: "active" }, { limit: 20 }),
  );
}

function pickList(lists, patient) {
  const payerType = patient.payer_type || "self_pay";
  const name = (patient.hmo_name || "").trim().toLowerCase();
  const of = (key) => lists.filter((l) => l.payer_key === key);
  const selfPay = of("self_pay")[0] || lists[0] || null;

  if (payerType === "self_pay") return selfPay;
  const key = payerType === "corporate" ? "corporate" : "hmo";
  const options = of(key);
  const named = name ? options.find((l) => (l.payer_name || "").trim().toLowerCase() === name) : null;
  return named || options.find((l) => !l.payer_name) || options[0] || selfPay;
}

async function listItem(db, tenantId, priceListId, code) {
  if (!priceListId || !code) return null;
  const rows = asList(
    await db.PriceListItem.filter(
      { tenant_id: tenantId, price_list_id: priceListId, service_code: code },
      { limit: 1 },
    ),
  );
  return rows[0] || null;
}

async function tariffPrice(db, tenantId, { code, category }) {
  if (code) {
    const byCode = asList(
      await db.TariffItem.filter(
        { tenant_id: tenantId, code, is_active: true },
        { limit: 1 },
      ),
    );
    if (byCode.length) return byCode[0];
  }
  if (category) {
    const byCategory = asList(
      await db.TariffItem.filter(
        { tenant_id: tenantId, category, is_active: true },
        { sort: "name", limit: 1 },
      ),
    );
    if (byCategory.length) return byCategory[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Posting
// ---------------------------------------------------------------------------

function invoiceTotals(lines, discountKobo, paidKobo) {
  const subtotal = lines.reduce((sum, l) => sum + (Number(l.line_total_kobo) || 0), 0);
  const discount = Math.min(Number(discountKobo) || 0, subtotal);
  const total = Math.max(0, subtotal - discount);
  const paid = Number(paidKobo) || 0;
  return {
    subtotal_kobo: subtotal,
    discount_kobo: discount,
    total_kobo: total,
    balance_kobo: Math.max(0, total - paid),
    status: paid <= 0 ? "open" : paid >= total ? "paid" : "part_paid",
  };
}

async function openInvoiceFor(db, tenantId, patientId, encounterId) {
  const rows = asList(
    await db.Invoice.filter(
      {
        tenant_id: tenantId,
        patient_id: patientId,
        encounter_id: encounterId || "",
        status: { $in: ["open", "part_paid"] },
      },
      { sort: "-created_date", limit: 1 },
    ),
  );
  return rows[0] || null;
}

/**
 * Post charges for a clinical event.
 * lines: [{ code, name, category, quantity, baseKobo, sourceId }]
 */
export async function postCharges(db, staff, { patient, encounter, source, lines, note }) {
  const tenantId = staff.tenant_id;
  const branchId =
    (encounter && encounter.branch_id) ||
    staff.branch_id ||
    (staff.branchIds ? staff.branchIds[0] : "");
  const lists = await activeLists(db, tenantId);
  const list = pickList(lists, patient);
  const coverage = Number(list?.coverage_percent) || 0;
  const now = new Date().toISOString();

  const priced = [];
  for (const raw of lines || []) {
    const quantity = Number(raw.quantity) || 1;
    if (quantity <= 0) continue;
    const override = await listItem(db, tenantId, list?.id, raw.code);
    let unit = override ? Number(override.price_kobo) || 0 : Number(raw.baseKobo) || 0;
    let name = raw.name;
    let code = raw.code || "";
    if (!unit) {
      const tariff = await tariffPrice(db, tenantId, { code: raw.code, category: raw.category });
      if (tariff) {
        unit = Number(tariff.price_kobo) || 0;
        name = name || tariff.name;
        code = code || tariff.code;
      }
    }
    if (unit <= 0 || !name) continue;
    const amount = Math.round(unit * quantity);
    const covered = Math.round((amount * coverage) / 100);
    priced.push({
      quantity,
      name,
      code,
      category: raw.category || "other",
      sourceId: raw.sourceId || source?.id || "",
      unit,
      amount,
      covered,
      patientPortion: amount - covered,
    });
  }

  if (!priced.length) {
    return { invoice: null, charges: [], covered_kobo: 0, patient_due_kobo: 0 };
  }

  const charges = [];
  for (const p of priced) {
    const charge = await db.Charge.create({
      tenant_id: tenantId,
      branch_id: branchId,
      patient_id: patient.id,
      encounter_id: encounter?.id || "",
      source_type: source?.type || "manual",
      source_id: p.sourceId,
      source_label: source?.label || "",
      service_code: p.code,
      service_name: p.name,
      category: p.category,
      quantity: p.quantity,
      unit_price_kobo: p.unit,
      amount_kobo: p.amount,
      payer_type: patient.payer_type || "self_pay",
      payer_name: patient.hmo_name || "",
      coverage_percent: coverage,
      covered_kobo: p.covered,
      patient_kobo: p.patientPortion,
      price_list_id: list?.id || "",
      status: "billed",
      invoice_id: "",
      posted_by_name: staff.full_name,
      posted_at: now,
    });
    charges.push(charge);
  }

  const patientDue = charges.reduce((sum, c) => sum + (Number(c.patient_kobo) || 0), 0);
  const coveredTotal = charges.reduce((sum, c) => sum + (Number(c.covered_kobo) || 0), 0);
  if (patientDue <= 0) {
    // Fully covered: nothing for the patient to pay, the payer portion is claimable.
    return { invoice: null, charges, covered_kobo: coveredTotal, patient_due_kobo: 0 };
  }

  const newLines = charges
    .filter((c) => Number(c.patient_kobo) > 0)
    .map((c) => ({
      charge_id: c.id,
      tariff_id: "",
      code: c.service_code,
      name: Number(c.quantity) > 1 ? `${c.service_name} × ${c.quantity}` : c.service_name,
      category: c.category,
      quantity: Number(c.quantity),
      unit_price_kobo: Math.round(Number(c.patient_kobo) / Number(c.quantity)),
      line_total_kobo: Number(c.patient_kobo),
      list_total_kobo: Number(c.amount_kobo),
      covered_kobo: Number(c.covered_kobo),
    }));

  const open = await openInvoiceFor(db, tenantId, patient.id, encounter?.id || "");
  let invoice;
  if (open) {
    const merged = [...(open.lines || []), ...newLines];
    invoice = await db.Invoice.update(open.id, {
      lines: merged,
      ...invoiceTotals(merged, open.discount_kobo, open.paid_kobo),
      covered_kobo: (Number(open.covered_kobo) || 0) + coveredTotal,
      patient_due_kobo: (Number(open.patient_due_kobo) || 0) + patientDue,
    });
  } else {
    const totals = invoiceTotals(newLines, 0, 0);
    invoice = await db.Invoice.create({
      tenant_id: tenantId,
      branch_id: branchId,
      patient_id: patient.id,
      encounter_id: encounter?.id || "",
      invoice_number: await nextInvoiceNumber(db, tenantId),
      lines: newLines,
      ...totals,
      covered_kobo: coveredTotal,
      patient_due_kobo: patientDue,
      price_list_id: list?.id || "",
      currency: "NGN",
      payer_type: patient.payer_type || "self_pay",
      hmo_name: patient.hmo_name || "",
      hmo_member_number: patient.hmo_member_number || "",
      status: "open",
      notes: note || "",
      issued_by_id: staff.user_id,
      issued_by_name: staff.full_name,
      issued_at: now,
    });
  }

  for (const charge of charges) {
    if (Number(charge.patient_kobo) > 0) {
      await db.Charge.update(charge.id, { invoice_id: invoice.id });
    }
  }

  await writeAudit(db, staff, {
    action: "create",
    resourceType: "Invoice",
    resourceId: invoice.id,
    patientId: patient.id,
    patientMrn: patient.mrn || "",
    purpose: "billing",
    detail: `${invoice.invoice_number} raised for ${source?.type || "services"} — ${(patientDue / 100).toFixed(2)} NGN to the patient, ${(coveredTotal / 100).toFixed(2)} NGN to the payer`,
  });

  return {
    invoice,
    charges,
    covered_kobo: coveredTotal,
    patient_due_kobo: patientDue,
  };
}

// ---------------------------------------------------------------------------
// Reversal: an order cancelled before the service is delivered
// ---------------------------------------------------------------------------

export async function reverseChargesForSource(db, staff, { sourceType, sourceIds, reason }) {
  const ids = (sourceIds || []).filter(Boolean);
  if (!ids.length) return { reversed: 0, invoice_ids: [] };

  const charges = asList(
    await db.Charge.filter(
      {
        tenant_id: staff.tenant_id,
        source_type: sourceType,
        source_id: { $in: ids },
        status: { $in: ["pending", "billed"] },
      },
      { limit: 100 },
    ),
  );
  if (!charges.length) return { reversed: 0, invoice_ids: [] };

  const now = new Date().toISOString();
  const invoiceIds = [...new Set(charges.map((c) => c.invoice_id).filter(Boolean))];

  for (const charge of charges) {
    await db.Charge.update(charge.id, {
      status: "reversed",
      reversed_at: now,
      reversal_reason: reason,
    });
  }

  const reversedIds = new Set(charges.map((c) => c.id));
  for (const invoiceId of invoiceIds) {
    const invoice = await db.Invoice.get(invoiceId).catch(() => null);
    if (!invoice || invoice.status === "void") continue;
    if (Number(invoice.paid_kobo) > 0) continue; // money received: needs a refund, not a silent edit

    const kept = (invoice.lines || []).filter((l) => !reversedIds.has(l.charge_id));
    const removed = charges.filter((c) => c.invoice_id === invoiceId);
    const coveredLeft = Math.max(
      0,
      (Number(invoice.covered_kobo) || 0) -
        removed.reduce((sum, c) => sum + (Number(c.covered_kobo) || 0), 0),
    );
    const dueLeft = Math.max(
      0,
      (Number(invoice.patient_due_kobo) || 0) -
        removed.reduce((sum, c) => sum + (Number(c.patient_kobo) || 0), 0),
    );

    if (!kept.length) {
      await db.Invoice.update(invoice.id, {
        lines: [],
        subtotal_kobo: 0,
        total_kobo: 0,
        balance_kobo: 0,
        covered_kobo: coveredLeft,
        patient_due_kobo: dueLeft,
        status: "void",
        void_reason: `All charges reversed: ${reason}`,
        voided_by_name: staff.full_name,
        voided_at: now,
      });
      continue;
    }

    await db.Invoice.update(invoice.id, {
      lines: kept,
      ...invoiceTotals(kept, invoice.discount_kobo, invoice.paid_kobo),
      covered_kobo: coveredLeft,
      patient_due_kobo: dueLeft,
    });
  }

  return { reversed: charges.length, invoice_ids: invoiceIds };
}

// ---------------------------------------------------------------------------
// Patient account statement (finance-safe: services and amounts only)
// ---------------------------------------------------------------------------

export async function depositBalanceOf(db, tenantId, patientId) {
  const rows = asList(
    await db.Payment.filter(
      { tenant_id: tenantId, patient_id: patientId },
      { sort: "-received_at", limit: 300 },
    ),
  );
  return rows.reduce((sum, p) => {
    const amount = Number(p.amount_kobo) || 0;
    if (p.type === "deposit") return sum + amount;
    if (p.type === "settlement" && p.funding === "deposit") return sum - amount;
    if (p.type === "refund" && p.funding === "deposit") return sum + amount;
    return sum;
  }, 0);
}

export async function getPatientAccount(db, staff, patient) {
  const tenantId = staff.tenant_id;
  const [chargeRows, invoiceRows, paymentRows] = await Promise.all([
    db.Charge.filter(
      { tenant_id: tenantId, patient_id: patient.id },
      { sort: "-posted_at", limit: 60 },
    ),
    db.Invoice.filter(
      { tenant_id: tenantId, patient_id: patient.id },
      { sort: "-issued_at", limit: 30 },
    ),
    db.Payment.filter(
      { tenant_id: tenantId, patient_id: patient.id },
      { sort: "-received_at", limit: 40 },
    ),
  ]);

  const charges = asList(chargeRows);
  const invoices = asList(invoiceRows);
  const payments = asList(paymentRows);

  return {
    patient: safePatient(patient),
    charges,
    invoices,
    payments,
    deposit_balance_kobo: await depositBalanceOf(db, tenantId, patient.id),
    totals: {
      charged_kobo: charges
        .filter((c) => c.status !== "reversed")
        .reduce((sum, c) => sum + (Number(c.amount_kobo) || 0), 0),
      covered_kobo: charges
        .filter((c) => ["billed", "claimed"].includes(c.status))
        .reduce((sum, c) => sum + (Number(c.covered_kobo) || 0), 0),
      outstanding_kobo: invoices
        .filter((i) => ["open", "part_paid"].includes(i.status))
        .reduce((sum, i) => sum + (Number(i.balance_kobo) || 0), 0),
      paid_kobo: payments
        .reduce((sum, p) => {
          const amount = Number(p.amount_kobo) || 0;
          if (p.type === "refund") return sum - amount;
          if (p.type === "settlement") return sum + amount;
          return sum;
        }, 0),
    },
  };
}