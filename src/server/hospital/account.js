import "server-only";
// Reads and numbering behind every patient account: whole ledgers, never a
// first page, because a balance worked out from part of the rows is wrong.
import { asList } from "@/server/hospital/access";
import { depositBalance, invoiceState } from "@/lib/hospital/accountCore";

const PAGE = 500;

export async function everyRow(entity, query, sort = "created_date") {
  const rows = [];
  let cursor;
  do {
    const page = await entity.page(query, { sort, limit: PAGE, ...(cursor ? { cursor } : {}) });
    rows.push(...page.items);
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor);
  return rows;
}

export async function loadLedger(db, tenantId, patientId) {
  const own = { tenant_id: tenantId, patient_id: patientId };
  const [charges, invoices, payments] = await Promise.all([
    everyRow(db.Charge, own, "-posted_at"),
    everyRow(db.Invoice, own, "-issued_at"),
    everyRow(db.Payment, own, "-received_at"),
  ]);
  return { charges, invoices, payments };
}

export const depositBalanceOf = async (db, tenantId, patientId) => depositBalance(await everyRow(db.Payment, { tenant_id: tenantId, patient_id: patientId }, "-received_at"));

const updated = (result) => Number(result?.updated ?? result?.modified_count ?? 0) > 0;

// One series per branch. The number is taken with a conditional update, so two
// desks and a gateway asking at once never get the same one.
export async function nextReceiptNumber(db, tenantId, branchId, prefix = "RCP") {
  const branch = branchId || "";
  const find = async () => asList(await db.ReceiptSeries.filter({ tenant_id: tenantId, branch_id: branch }, { sort: "created_date", limit: 1 }))[0];
  let series = await find();
  if (!series) {
    const last = await db.Payment.count({ tenant_id: tenantId, branch_id: branch });
    await db.ReceiptSeries.create({ tenant_id: tenantId, branch_id: branch, last });
    series = await find(); // The earliest row wins if two were made.
  }
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const next = Number(series.last) + 1;
    if (updated(await db.ReceiptSeries.updateMany({ id: series.id, last: series.last }, { $set: { last: next } }))) return `${prefix}-${String(next).padStart(6, "0")}`;
    series = await db.ReceiptSeries.get(series.id);
  }
  throw new Error("Receipts are very busy. Please try again.");
}

// Brings a bill in line with its own receipts, and its charges with the bill.
export async function refreshInvoice(db, invoiceId) {
  const invoice = await db.Invoice.get(invoiceId);
  const payments = await everyRow(db.Payment, { tenant_id: invoice.tenant_id, invoice_id: invoice.id });
  const state = invoiceState(invoice, payments);
  const saved = await db.Invoice.update(invoice.id, state);
  if (state.status === "paid") {
    await db.Charge.updateMany({ tenant_id: invoice.tenant_id, invoice_id: invoice.id, status: "billed" }, { $set: { status: "paid" } });
  }
  return saved;
}
