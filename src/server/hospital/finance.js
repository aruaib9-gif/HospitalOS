import "server-only";
// Finance: price lists per payer, discount approvals, the daily picture and
// the export the accounting system reads. Never exposes clinical content.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  writeAudit,
  branchScope,
} from "@/server/hospital/access";
import {
  ensureBillingSeed,
  lagosDay,
  safePatient,
} from "@/server/hospital/charges";

import { flowChanged } from "@/server/hospital/flow";

const MAX_KOBO = 100_000_000_000;

async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: unique } }, { limit: 200 }),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

const nameOf = (p) => (p ? [p.given_name, p.family_name].filter(Boolean).join(" ") : "Unknown patient");
const daysSince = (iso) =>
  iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : 0;

// ---------------------------------------------------------------------------
// Daily picture
// ---------------------------------------------------------------------------

export const getFinanceBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: z.string().max(10).optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "billing" });
    await ensureBillingSeed(db, staff);

    const date = data?.date || lagosDay();
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };

    const [payments, invoices, charges, refunds, discounts, tills] = await Promise.all([
      db.Payment.filter(scope, { sort: "-received_at", limit: 500 }),
      db.Invoice.filter(
        { ...scope, status: { $in: ["open", "part_paid"] } },
        { sort: "issued_at", limit: 300 },
      ),
      db.Charge.filter(scope, { sort: "-posted_at", limit: 500 }),
      db.Refund.filter({ ...scope, status: "requested" }, { limit: 60 }),
      db.Invoice.filter(
        { ...scope, discount_status: "requested" },
        { limit: 60 },
      ),
      db.TillSession.filter({ ...scope }, { sort: "-opened_at", limit: 20 }),
    ]);

    const dayPayments = asList(payments).filter((p) => lagosDay(p.received_at) === date);
    const settled = dayPayments.filter((p) => p.type === "settlement" && p.status !== "pending");
    const refunded = dayPayments.filter((p) => p.type === "refund");
    const deposits = dayPayments.filter((p) => p.type === "deposit");
    const dayCharges = asList(charges).filter(
      (c) => lagosDay(c.posted_at) === date && c.status !== "reversed",
    );

    const group = (rows, key, value) => {
      const map = new Map();
      for (const row of rows) {
        const k = key(row);
        if (!k) continue;
        map.set(k, (map.get(k) || 0) + (Number(value(row)) || 0));
      }
      return [...map.entries()]
        .map(([label, amount]) => ({ label, amount_kobo: amount }))
        .sort((a, b) => b.amount_kobo - a.amount_kobo);
    };

    const patients = await patientsById(db, staff.tenant_id, [
      ...asList(invoices).map((i) => i.patient_id),
      ...asList(refunds).map((r) => r.patient_id),
      ...asList(discounts).map((i) => i.patient_id),
    ]);

    const buckets = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
    const debtors = asList(invoices)
      .map((invoice) => {
        const days = daysSince(invoice.issued_at);
        const bucket = days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
        buckets[bucket] += Number(invoice.balance_kobo) || 0;
        return {
          id: invoice.id,
          invoice_number: invoice.invoice_number,
          patient_id: invoice.patient_id,
          patient_name: nameOf(patients[invoice.patient_id]),
          mrn: patients[invoice.patient_id]?.mrn || "",
          payer_type: invoice.payer_type,
          balance_kobo: Number(invoice.balance_kobo) || 0,
          days,
          bucket,
          status: invoice.status,
        };
      })
      .sort((a, b) => b.days - a.days);

    const collected =
      settled.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0) +
      deposits.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0) -
      refunded.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0);

    return {
      date,
      discount_threshold_percent: Number(tenant?.discount_threshold_percent) || 0,
      totals: {
        revenue_kobo: settled.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0),
        deposits_kobo: deposits.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0),
        refunds_kobo: refunded.reduce((s, p) => s + (Number(p.amount_kobo) || 0), 0),
        collected_kobo: collected,
        receipts: dayPayments.filter((p) => p.type !== "refund").length,
        charges_kobo: dayCharges.reduce((s, c) => s + (Number(c.amount_kobo) || 0), 0),
        claimable_kobo: asList(charges)
          .filter((c) => ["billed", "claimed"].includes(c.status))
          .reduce((s, c) => s + (Number(c.covered_kobo) || 0), 0),
        outstanding_kobo: asList(invoices).reduce((s, i) => s + (Number(i.balance_kobo) || 0), 0),
      },
      methods: group(settled, (p) => p.funding, (p) => p.amount_kobo),
      lines: group(dayCharges, (c) => c.category, (c) => c.amount_kobo),
      cashiers: group(settled, (p) => p.received_by_name, (p) => p.amount_kobo),
      debtors: { buckets, rows: debtors.slice(0, 40), total_kobo: debtors.reduce((s, d) => s + d.balance_kobo, 0) },
      approvals: { refunds: asList(refunds).length, discounts: asList(discounts).length },
      tills: asList(tills).map((t) => ({
        ...t,
        needs_sign_off: t.status === "closed" && !t.supervisor_signed_at,
      })),
    };
  });

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------

export const getApprovals = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });

    const [refunds, discounts] = await Promise.all([
      db.Refund.filter(
        { tenant_id: staff.tenant_id, status: { $in: ["requested", "approved"] } },
        { sort: "-requested_at", limit: 60 },
      ),
      db.Invoice.filter(
        { tenant_id: staff.tenant_id, discount_status: "requested" },
        { sort: "-issued_at", limit: 60 },
      ),
    ]);

    const patients = await patientsById(db, staff.tenant_id, [
      ...asList(refunds).map((r) => r.patient_id),
      ...asList(discounts).map((i) => i.patient_id),
    ]);

    return {
      refunds: asList(refunds).map((r) => ({
        ...r,
        patient_name: nameOf(patients[r.patient_id]),
        mrn: patients[r.patient_id]?.mrn || "",
      })),
      discounts: asList(discounts).map((i) => ({
        id: i.id,
        invoice_number: i.invoice_number,
        patient_id: i.patient_id,
        patient_name: nameOf(patients[i.patient_id]),
        mrn: patients[i.patient_id]?.mrn || "",
        subtotal_kobo: i.subtotal_kobo,
        discount_percent: i.discount_percent,
        discount_reason: i.discount_reason,
        discount_requested_by_name: i.discount_requested_by_name,
        discount_requested_by_id: i.discount_requested_by_id,
      })),
    };
  });

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

function discounted(subtotal, percent) {
  const value = Math.min(100, Math.max(0, Number(percent) || 0));
  const discount = Math.round((Number(subtotal) || 0) * (value / 100));
  return { percent: value, discount, total: Math.max(0, Number(subtotal) - discount) };
}

export const applyDiscount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      invoiceId: z.string().min(1),
      percent: z.number().min(0).max(100),
      reason: z.string().min(5).max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant, actor } = await authorize(db, context.user, { action: "discount.apply" });

    const invoice = await db.Invoice.get(data.invoiceId).catch(() => null);
    if (!invoice || invoice.tenant_id !== staff.tenant_id) {
      throw new AccessError("Invoice not found.", "NOT_FOUND", 404);
    }
    if (["void", "paid"].includes(invoice.status)) {
      throw new AccessError("That invoice can no longer be discounted.", "BAD_STATE", 400);
    }

    const threshold = Number(tenant?.discount_threshold_percent) || 0;
    const needsApproval = data.percent > threshold && !actor.permissions.has("discount.approve");
    const calc = discounted(invoice.subtotal_kobo, data.percent);
    if (calc.total < Number(invoice.paid_kobo)) {
      throw new AccessError(
        "That discount would take the invoice below what has already been paid. Refund the difference first.",
        "BELOW_PAID",
        400,
      );
    }

    if (needsApproval) {
      const requested = await db.Invoice.update(invoice.id, {
        discount_percent: calc.percent,
        discount_reason: data.reason,
        discount_status: "requested",
        discount_requested_by_id: staff.user_id,
        discount_requested_by_name: staff.full_name,
      });
      await writeAudit(db, staff, {
        action: "update",
        resourceType: "Invoice",
        resourceId: invoice.id,
        patientId: invoice.patient_id,
        purpose: "discount request",
        detail: `${calc.percent}% discount requested on ${invoice.invoice_number} (above the ${threshold}% cashier limit)`,
      });
      return { invoice: requested, pending: true };
    }

    const applied = await db.Invoice.update(invoice.id, {
      discount_percent: calc.percent,
      discount_kobo: calc.discount,
      discount_reason: data.reason,
      discount_status: "approved",
      discount_requested_by_id: staff.user_id,
      discount_requested_by_name: staff.full_name,
      discount_approved_by_id: staff.user_id,
      discount_approved_by_name: `${staff.full_name} (within authority)`,
      discount_approved_at: new Date().toISOString(),
      total_kobo: calc.total,
      balance_kobo: Math.max(0, calc.total - Number(invoice.paid_kobo)),
      status:
        Number(invoice.paid_kobo) >= calc.total
          ? "paid"
          : Number(invoice.paid_kobo) > 0
            ? "part_paid"
            : "open",
    });

    await writeAudit(db, staff, {
      action: "approve",
      resourceType: "Invoice",
      resourceId: invoice.id,
      patientId: invoice.patient_id,
      purpose: "discount",
      detail: `${calc.percent}% discount applied to ${invoice.invoice_number}. Reason: ${data.reason}`,
    });
    await flowChanged(db, staff.tenant_id, invoice.patient_id);
    return { invoice: applied, pending: false };
  });

export const decideDiscount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      invoiceId: z.string().min(1),
      approve: z.boolean(),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "discount.approve" });

    const invoice = await db.Invoice.get(data.invoiceId).catch(() => null);
    if (!invoice || invoice.tenant_id !== staff.tenant_id) {
      throw new AccessError("Invoice not found.", "NOT_FOUND", 404);
    }
    if (invoice.discount_status !== "requested") {
      throw new AccessError("There is no discount awaiting approval here.", "BAD_STATE", 400);
    }
    if (invoice.discount_requested_by_id === staff.user_id) {
      throw new AccessError(
        "A discount above the cashier limit must be approved by someone else.",
        "SEGREGATION",
      );
    }

    if (!data.approve) {
      const rejected = await db.Invoice.update(invoice.id, {
        discount_status: "rejected",
        discount_kobo: 0,
        total_kobo: invoice.subtotal_kobo,
        balance_kobo: Math.max(0, Number(invoice.subtotal_kobo) - Number(invoice.paid_kobo)),
        status: Number(invoice.paid_kobo) > 0 ? "part_paid" : "open",
        discount_approved_by_name: staff.full_name,
        discount_approved_at: new Date().toISOString(),
      });
      await writeAudit(db, staff, {
        action: "update",
        resourceType: "Invoice",
        resourceId: invoice.id,
        patientId: invoice.patient_id,
        purpose: "discount decision",
        detail: `Discount rejected on ${invoice.invoice_number}. ${data.note || ""}`,
      });
      return rejected;
    }

    const calc = discounted(invoice.subtotal_kobo, invoice.discount_percent);
    if (calc.total < Number(invoice.paid_kobo)) {
      throw new AccessError("That discount would take the invoice below what was paid.", "BELOW_PAID", 400);
    }
    const approved = await db.Invoice.update(invoice.id, {
      discount_kobo: calc.discount,
      discount_status: "approved",
      discount_approved_by_id: staff.user_id,
      discount_approved_by_name: staff.full_name,
      discount_approved_at: new Date().toISOString(),
      total_kobo: calc.total,
      balance_kobo: Math.max(0, calc.total - Number(invoice.paid_kobo)),
      status:
        Number(invoice.paid_kobo) >= calc.total
          ? "paid"
          : Number(invoice.paid_kobo) > 0
            ? "part_paid"
            : "open",
    });
    await writeAudit(db, staff, {
      action: "approve",
      resourceType: "Invoice",
      resourceId: invoice.id,
      patientId: invoice.patient_id,
      purpose: "discount decision",
      detail: `${calc.percent}% discount approved on ${invoice.invoice_number}`,
    });
    await flowChanged(db, staff.tenant_id, invoice.patient_id);
    return approved;
  });

// ---------------------------------------------------------------------------
// Price lists per payer
// ---------------------------------------------------------------------------

export const listPriceLists = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });
    await ensureBillingSeed(db, staff);

    const [lists, items, tariff] = await Promise.all([
      db.PriceList.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 40 }),
      db.PriceListItem.filter({ tenant_id: staff.tenant_id }, { limit: 600 }),
      db.TariffItem.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "name", limit: 400 },
      ),
    ]);

    const rows = asList(lists);
    const itemRows = asList(items);
    return {
      lists: rows.map((list) => ({
        ...list,
        items: itemRows.filter((i) => i.price_list_id === list.id),
      })),
      tariff: asList(tariff),
    };
  });

export const savePriceList = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      payerKey: z.enum(["self_pay", "hmo", "corporate", "nhia"]),
      payerName: z.string().max(80).optional(),
      coveragePercent: z.number().min(0).max(100),
      notes: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "tariff.edit" });

    const payload = {
      tenant_id: staff.tenant_id,
      name: data.name.trim(),
      payer_key: data.payerKey,
      payer_name: (data.payerName || "").trim(),
      coverage_percent: data.coveragePercent,
      effective_from: lagosDay(),
      status: "active",
      notes: data.notes || "",
      updated_by_name: staff.full_name,
    };

    const saved = data.id
      ? await db.PriceList.update(data.id, payload)
      : await db.PriceList.create(payload);

    await writeAudit(db, staff, {
      action: data.id ? "update" : "create",
      resourceType: "PriceList",
      resourceId: saved.id,
      purpose: "pricing",
      detail: `${saved.name}: payer covers ${saved.coverage_percent}%`,
    });
    return saved;
  });

export const setPriceListItem = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      priceListId: z.string().min(1),
      serviceCode: z.string().min(1).max(30),
      serviceName: z.string().max(160).optional(),
      priceKobo: z.number().int().min(0).max(MAX_KOBO),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "tariff.edit" });

    const list = await db.PriceList.get(data.priceListId).catch(() => null);
    if (!list || list.tenant_id !== staff.tenant_id) {
      throw new AccessError("Price list not found.", "NOT_FOUND", 404);
    }

    const existing = asList(
      await db.PriceListItem.filter(
        { tenant_id: staff.tenant_id, price_list_id: list.id, service_code: data.serviceCode },
        { limit: 1 },
      ),
    )[0];

    const payload = {
      tenant_id: staff.tenant_id,
      price_list_id: list.id,
      service_code: data.serviceCode,
      service_name: data.serviceName || data.serviceCode,
      price_kobo: data.priceKobo,
    };
    const saved = existing
      ? await db.PriceListItem.update(existing.id, payload)
      : await db.PriceListItem.create(payload);

    await writeAudit(db, staff, {
      action: existing ? "update" : "create",
      resourceType: "PriceList",
      resourceId: list.id,
      purpose: "pricing",
      detail: `${saved.service_code} priced at ${(saved.price_kobo / 100).toFixed(2)} NGN on ${list.name}`,
    });
    return saved;
  });

// ---------------------------------------------------------------------------
// Journal export for the accounting system
// ---------------------------------------------------------------------------

export const getJournalRows = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: z.string().max(10).optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });

    const date = data?.date || lagosDay();
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const [payments, invoices] = await Promise.all([
      db.Payment.filter(scope, { sort: "-received_at", limit: 500 }),
      db.Invoice.filter(scope, { sort: "-issued_at", limit: 300 }),
    ]);

    const invoiceById = Object.fromEntries(asList(invoices).map((i) => [i.id, i]));
    const patients = await patientsById(
      db,
      staff.tenant_id,
      asList(payments).map((p) => p.patient_id),
    );

    const rows = asList(payments)
      .filter((p) => lagosDay(p.received_at) === date && p.status !== "pending")
      .map((p) => {
        const invoice = invoiceById[p.invoice_id];
        const line = (invoice?.lines || [])
          .map((l) => l.category)
          .filter((c, i, all) => c && all.indexOf(c) === i)
          .join(" + ");
        return {
          date,
          receipt: p.receipt_number || "",
          patient: safePatient(patients[p.patient_id]).name,
          mrn: patients[p.patient_id]?.mrn || "",
          service_line: line || (p.type === "deposit" ? "Deposit" : "Other"),
          method: p.funding,
          type: p.type,
          amount_naira: ((Number(p.amount_kobo) || 0) / 100).toFixed(2),
          cashier: p.received_by_name || "",
          reference: p.reference || "",
        };
      });

    return { date, rows };
  });