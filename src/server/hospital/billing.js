import "server-only";
// Billing & deposits. Every amount is an integer in kobo; the server prices
// catalogue lines itself and never trusts a figure from the browser.
//
// A deposit is patient money held on account. It is not revenue: it becomes
// revenue only when it settles an invoice.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import { patientName } from "@/lib/hospital/format";
import { ensureBillingSeed, nextReceiptNumber } from "@/server/hospital/charges";

const MAX_KOBO = 100_000_000_000; // ₦1bn — a sanity ceiling, not a policy
const amountKobo = z.number().int().min(1).max(MAX_KOBO);
const LAGOS = "Africa/Lagos";

export const lagosDay = (iso = new Date().toISOString()) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: LAGOS });

export const toKobo = (value) => Math.round((Number(value) || 0) * 100);

function statusFor(total, paid) {
  if (paid <= 0) return "open";
  if (paid >= total) return "paid";
  return "part_paid";
}

async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: unique } }, { limit: 200 }),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

// Money held on account = deposits in, minus what was spent from the account,
// plus anything refunded back to it.
async function depositBalance(db, tenantId, patientId) {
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

async function loadInvoice(db, staff, invoiceId) {
  const invoice = await db.Invoice.get(invoiceId).catch(() => null);
  if (!invoice) throw new AccessError("Invoice not found.", "NOT_FOUND", 404);
  if (invoice.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Invoice", invoiceId);
  if (staff.branchIds && invoice.branch_id && !staff.branchIds.includes(invoice.branch_id)) {
    await denyForeign(db, staff, "Invoice", invoiceId);
  }
  return invoice;
}

const branchScope = (staff) =>
  staff.branchIds ? { branch_id: { $in: staff.branchIds } } : {};

// Money taken in cash is only accountable if it is tied to an open till.
async function myOpenTill(db, staff) {
  const rows = asList(
    await db.TillSession.filter(
      { tenant_id: staff.tenant_id, cashier_id: staff.user_id, status: "open" },
      { sort: "-opened_at", limit: 1 },
    ),
  );
  return rows[0] || null;
}

export const getBillingBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ includeClosed: z.boolean().optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });
    await ensureBillingSeed(db, staff);

    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const invoiceFilter = data?.includeClosed
      ? scope
      : { ...scope, status: { $in: ["open", "part_paid"] } };

    const [invoices, tariff, payments] = await Promise.all([
      db.Invoice.filter(invoiceFilter, { sort: "-created_date", limit: 60 }),
      db.TariffItem.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "name", limit: 400 },
      ),
      db.Payment.filter(scope, { sort: "-received_at", limit: 300 }),
    ]);

    const invoiceRows = asList(invoices);
    const paymentRows = asList(payments);
    const patients = await patientsById(db, staff.tenant_id, [
      ...invoiceRows.map((i) => i.patient_id),
      ...paymentRows.map((p) => p.patient_id),
    ]);

    const today = lagosDay();
    const todays = paymentRows.filter((p) => lagosDay(p.received_at) === today);
    const collected = todays.reduce((sum, p) => {
      const amount = Number(p.amount_kobo) || 0;
      if (p.type === "refund") return sum - amount;
      return sum + amount;
    }, 0);

    const heldByPatient = new Map();
    for (const p of paymentRows) {
      const amount = Number(p.amount_kobo) || 0;
      let delta = 0;
      if (p.type === "deposit") delta = amount;
      else if (p.type === "settlement" && p.funding === "deposit") delta = -amount;
      else if (p.type === "refund" && p.funding === "deposit") delta = amount;
      if (!delta) continue;
      heldByPatient.set(p.patient_id, (heldByPatient.get(p.patient_id) || 0) + delta);
    }
    const deposits = [...heldByPatient.entries()]
      .filter(([, balance]) => balance > 0)
      .map(([patientId, balance]) => ({
        patient_id: patientId,
        patient_name: patientName(patients[patientId]),
        mrn: patients[patientId]?.mrn || "",
        balance_kobo: balance,
      }))
      .sort((a, b) => b.balance_kobo - a.balance_kobo)
      .slice(0, 25);

    return {
      invoices: invoiceRows.map((invoice) => ({
        ...invoice,
        patient_name: patientName(patients[invoice.patient_id]),
        mrn: patients[invoice.patient_id]?.mrn || "",
      })),
      tariff: asList(tariff),
      deposits,
      collected_kobo: collected,
      outstanding_kobo: invoiceRows.reduce((sum, i) => sum + (Number(i.balance_kobo) || 0), 0),
      claimable_kobo: invoiceRows.reduce((sum, i) => sum + (Number(i.covered_kobo) || 0), 0),
      deposits_held_kobo: deposits.reduce((sum, d) => sum + d.balance_kobo, 0),
      open_count: invoiceRows.length,
      currency: "NGN",
    };
  });

export const listTariff = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });
    const items = asList(
      await db.TariffItem.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 400 }),
    );
    return { items };
  });

export const saveTariffItem = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      code: z.string().min(1).max(30),
      name: z.string().min(1).max(160),
      category: z.enum(["consultation", "procedure", "laboratory", "pharmacy", "bed", "other"]),
      priceKobo: amountKobo,
      note: z.string().max(200).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "tariff.edit" });

    const payload = {
      tenant_id: staff.tenant_id,
      branch_id: "",
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      category: data.category,
      price_kobo: data.priceKobo,
      currency: "NGN",
      is_active: data.isActive !== false,
      note: data.note || "",
      updated_by_name: staff.full_name,
    };

    let saved;
    if (data.id) {
      const existing = await db.TariffItem.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw new AccessError("Price-list item not found.", "NOT_FOUND", 404);
      }
      saved = await db.TariffItem.update(data.id, payload);
    } else {
      const clash = asList(
        await db.TariffItem.filter(
          { tenant_id: staff.tenant_id, code: payload.code },
          { limit: 1 },
        ),
      );
      if (clash.length) {
        throw new AccessError(`A tariff item with the code ${payload.code} already exists.`, "DUPLICATE", 409);
      }
      saved = await db.TariffItem.create(payload);
    }

    await writeAudit(db, staff, {
      action: data.id ? "update" : "create",
      resourceType: "TariffItem",
      resourceId: saved.id,
      purpose: "price list",
      detail: `${saved.name} priced at ${(saved.price_kobo / 100).toFixed(2)} NGN`,
    });

    return saved;
  });

export const createInvoice = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      encounterId: z.string().optional(),
      lines: z
        .array(
          z.object({
            tariffId: z.string().optional(),
            code: z.string().max(30).optional(),
            name: z.string().min(1).max(160),
            category: z.string().max(20).optional(),
            quantity: z.number().min(0.01).max(999),
            unitPriceKobo: z.number().int().min(0).max(MAX_KOBO).optional(),
          }),
        )
        .min(1)
        .max(40),
      discountKobo: z.number().int().min(0).max(MAX_KOBO).optional(),
      notes: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "invoice.create" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const lines = [];
    for (const line of data.lines) {
      let unit = line.unitPriceKobo;
      let code = line.code || "";
      let name = line.name;
      let category = line.category || "other";

      // A catalogue line is priced from the facility's own tariff, never from
      // the figure the browser sent.
      if (line.tariffId) {
        const item = await db.TariffItem.get(line.tariffId).catch(() => null);
        if (!item || item.tenant_id !== staff.tenant_id) {
          throw new AccessError(`Price-list item "${line.name}" is not available.`, "BAD_LINE", 400);
        }
        unit = Number(item.price_kobo) || 0;
        code = item.code;
        name = item.name;
        category = item.category;
      }
      if (unit === undefined || unit === null) {
        throw new AccessError(`Set a price for "${name}".`, "BAD_LINE", 400);
      }

      const quantity = Number(line.quantity);
      lines.push({
        tariff_id: line.tariffId || "",
        code,
        name,
        category,
        quantity,
        unit_price_kobo: unit,
        line_total_kobo: Math.round(quantity * unit),
      });
    }

    const subtotal = lines.reduce((sum, l) => sum + l.line_total_kobo, 0);
    const discount = Math.min(Number(data.discountKobo) || 0, subtotal);
    const total = subtotal - discount;
    if (total <= 0) {
      throw new AccessError("An invoice must total more than zero.", "BAD_TOTAL", 400);
    }

    const count = await db.Invoice.count({ tenant_id: staff.tenant_id });
    const now = new Date();
    const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const invoiceNumber = `INV-${stamp}-${String(count + 1).padStart(4, "0")}`;

    const invoice = await db.Invoice.create({
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
      patient_id: patient.id,
      encounter_id: data.encounterId || "",
      invoice_number: invoiceNumber,
      lines,
      subtotal_kobo: subtotal,
      discount_kobo: discount,
      total_kobo: total,
      paid_kobo: 0,
      balance_kobo: total,
      currency: "NGN",
      payer_type: patient.payer_type || "self_pay",
      hmo_name: patient.hmo_name || "",
      hmo_member_number: patient.hmo_member_number || "",
      status: "open",
      notes: data.notes || "",
      issued_by_id: staff.user_id,
      issued_by_name: staff.full_name,
      issued_at: now.toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Invoice",
      resourceId: invoice.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "billing",
      detail: `${invoiceNumber} raised for ${(total / 100).toFixed(2)} NGN (${lines.length} line items)`,
    });

    return invoice;
  });

export const getInvoice = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ invoiceId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });

    const invoice = await loadInvoice(db, staff, data.invoiceId);
    const { patient } = await loadPatient(db, staff, invoice.patient_id);

    const payments = asList(
      await db.Payment.filter(
        { tenant_id: staff.tenant_id, invoice_id: invoice.id },
        { sort: "-received_at", limit: 100 },
      ),
    );
    const balance = await depositBalance(db, staff.tenant_id, patient.id);
    const charges = asList(
      await db.Charge.filter(
        { tenant_id: staff.tenant_id, invoice_id: invoice.id },
        { sort: "-posted_at", limit: 60 },
      ),
    );
    const refunds = asList(
      await db.Refund.filter(
        { tenant_id: staff.tenant_id, invoice_id: invoice.id },
        { sort: "-requested_at", limit: 20 },
      ),
    );

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "Invoice",
      resourceId: invoice.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "billing",
      detail: `Opened ${invoice.invoice_number}`,
    });

    return {
      invoice,
      patient: {
        id: patient.id,
        mrn: patient.mrn,
        name: patientName(patient),
        sex: patient.sex,
        birth_date: patient.birth_date,
        phone: patient.phone,
        payer_type: patient.payer_type,
        hmo_name: patient.hmo_name,
        restricted: !!patient.restricted,
      },
      payments,
      charges,
      refunds,
      deposit_balance_kobo: balance,
    };
  });

export const recordPayment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      invoiceId: z.string().min(1),
      amountKobo,
      funding: z.enum(["cash", "pos", "transfer", "deposit", "hmo"]),
      reference: z.string().max(60).optional(),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });

    const invoice = await loadInvoice(db, staff, data.invoiceId);
    if (invoice.status === "void") {
      throw new AccessError("This invoice was voided and cannot take payments.", "INVOICE_VOID");
    }
    if (invoice.status === "paid") {
      throw new AccessError("This invoice is already settled.", "INVOICE_PAID");
    }

    const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
    if (data.amountKobo > balance) {
      throw new AccessError(
        `That is more than the outstanding balance of ${(balance / 100).toFixed(2)} NGN.`,
        "OVERPAYMENT",
        400,
      );
    }

    if (data.funding === "deposit") {
      const held = await depositBalance(db, staff.tenant_id, invoice.patient_id);
      if (held < data.amountKobo) {
        throw new AccessError(
          `Only ${(held / 100).toFixed(2)} NGN is held on this patient's account.`,
          "INSUFFICIENT_DEPOSIT",
          400,
        );
      }
    }

    const paid = Number(invoice.paid_kobo) + data.amountKobo;
    const branchId = invoice.branch_id || staff.branch_id || "";
    const till = await myOpenTill(db, staff);
    const payment = await db.Payment.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      patient_id: invoice.patient_id,
      invoice_id: invoice.id,
      receipt_number: await nextReceiptNumber(db, staff.tenant_id, branchId, "RCP"),
      type: "settlement",
      funding: data.funding,
      amount_kobo: data.amountKobo,
      currency: "NGN",
      reference: data.reference || "",
      note: data.note || "",
      received_by_id: staff.user_id,
      received_by_name: staff.full_name,
      received_at: new Date().toISOString(),
      till_session_id: till?.id || "",
      status: "verified",
    });

    const nextStatus = statusFor(Number(invoice.total_kobo), paid);
    const updated = await db.Invoice.update(invoice.id, {
      paid_kobo: paid,
      balance_kobo: Math.max(0, Number(invoice.total_kobo) - paid),
      status: nextStatus,
    });

    // The patient's share of each charge settles with the invoice; an HMO
    // payment marks the payer portion as claimed instead.
    if (nextStatus === "paid" || data.funding === "hmo") {
      const charges = asList(
        await db.Charge.filter(
          { tenant_id: staff.tenant_id, invoice_id: invoice.id, status: "billed" },
          { limit: 60 },
        ),
      );
      for (const charge of charges) {
        const coveredOnly = Number(charge.patient_kobo) === 0;
        await db.Charge.update(charge.id, {
          status: data.funding === "hmo" || coveredOnly ? "claimed" : "paid",
        });
      }
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Payment",
      resourceId: payment.id,
      patientId: invoice.patient_id,
      purpose: "billing",
      detail: `${(data.amountKobo / 100).toFixed(2)} NGN received by ${data.funding} against ${invoice.invoice_number} (${payment.receipt_number})`,
    });

    return {
      invoice: updated,
      payment,
      deposit_balance_kobo: await depositBalance(db, staff.tenant_id, invoice.patient_id),
    };
  });

export const takeDeposit = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      amountKobo,
      funding: z.enum(["cash", "pos", "transfer"]),
      reference: z.string().max(60).optional(),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const branchId = staff.branch_id || (staff.branchIds ? staff.branchIds[0] : "");
    const till = await myOpenTill(db, staff);
    const payment = await db.Payment.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      patient_id: patient.id,
      invoice_id: "",
      receipt_number: await nextReceiptNumber(db, staff.tenant_id, branchId, "RCP"),
      type: "deposit",
      funding: data.funding,
      amount_kobo: data.amountKobo,
      currency: "NGN",
      reference: data.reference || "",
      note: data.note || "",
      received_by_id: staff.user_id,
      received_by_name: staff.full_name,
      received_at: new Date().toISOString(),
      till_session_id: till?.id || "",
      status: "verified",
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Payment",
      resourceId: payment.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "deposit",
      detail: `${(data.amountKobo / 100).toFixed(2)} NGN deposit taken (${payment.receipt_number})`,
    });

    return {
      payment,
      deposit_balance_kobo: await depositBalance(db, staff.tenant_id, patient.id),
    };
  });

export const voidInvoice = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ invoiceId: z.string().min(1), reason: z.string().min(5).max(200) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing", write: true });

    const invoice = await loadInvoice(db, staff, data.invoiceId);
    if (invoice.status === "void") throw new AccessError("This invoice is already void.", "BAD_STATE", 400);
    if (Number(invoice.paid_kobo) > 0) {
      throw new AccessError(
        "Money has been received against this invoice. Reverse the payment before voiding it.",
        "HAS_PAYMENTS",
        400,
      );
    }

    const updated = await db.Invoice.update(invoice.id, {
      status: "void",
      void_reason: data.reason,
      voided_by_name: staff.full_name,
      voided_at: new Date().toISOString(),
      balance_kobo: 0,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Invoice",
      resourceId: invoice.id,
      patientId: invoice.patient_id,
      purpose: "billing correction",
      detail: `${invoice.invoice_number} voided. Reason: ${data.reason}`,
    });

    return updated;
  });