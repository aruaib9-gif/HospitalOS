// The money rules shared by the cashier, the gateways and the patient portal.
// Pure functions in integer kobo, no database, so both sides always agree.

export const CONFIRM_MINUTES = 30;

const num = (value) => Number(value) || 0;
export const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }) : "");

// Money the hospital has not confirmed (or has turned down) never counts.
export const counts = (p) => !["pending", "rejected"].includes(p.status);
export const isOpen = (invoice) => ["open", "part_paid"].includes(invoice.status);

const depositIds = (payments) => new Set(payments.filter((p) => p.type === "deposit").map((p) => p.id));

function depositDelta(p, deposits) {
  const amount = num(p.amount_kobo);
  if (p.type === "deposit") return amount;
  if (p.type === "settlement") return p.funding === "deposit" ? -amount : 0;
  if (p.funding === "deposit") return amount; // a bill refunded back onto the account
  return deposits.has(p.reversal_of) ? -amount : 0; // the deposit itself handed back
}

function owedDelta(p) {
  if (!p.invoice_id) return 0;
  if (p.type === "settlement") return -num(p.amount_kobo);
  return p.type === "refund" ? num(p.amount_kobo) : 0;
}

export function depositBalance(payments) {
  const deposits = depositIds(payments);
  return payments.filter(counts).reduce((sum, p) => sum + depositDelta(p, deposits), 0);
}

// What an invoice's own receipts say it has been paid. Worked out afresh each
// time, so doing it twice changes nothing.
export function invoiceState(invoice, payments) {
  const total = num(invoice.total_kobo);
  const paid = Math.max(0, -payments.filter((p) => counts(p) && p.invoice_id === invoice.id).reduce((sum, p) => sum + owedDelta(p), 0));
  return { paid_kobo: paid, balance_kobo: Math.max(0, total - paid), status: paid <= 0 ? "open" : paid >= total ? "paid" : "part_paid" };
}

// Money goes to the bills in the order given. Anything left is held as deposit.
export function allocate(amount, invoices) {
  const parts = [];
  let left = amount;
  for (const invoice of invoices) {
    const part = Math.min(left, num(invoice.balance_kobo));
    if (part > 0) parts.push({ invoice_id: invoice.id, amount_kobo: part });
    left -= Math.max(0, part);
  }
  if (left > 0) parts.push({ invoice_id: "", amount_kobo: left });
  return parts;
}

export function accountTotals({ charges, invoices, payments }) {
  const live = charges.filter((c) => c.status !== "reversed");
  return {
    charged_kobo: live.reduce((sum, c) => sum + num(c.amount_kobo), 0),
    covered_kobo: live.filter((c) => ["billed", "claimed"].includes(c.status)).reduce((sum, c) => sum + num(c.covered_kobo), 0),
    outstanding_kobo: invoices.filter(isOpen).reduce((sum, i) => sum + num(i.balance_kobo), 0),
    // A deposit handed back was never a payment for a bill.
    paid_kobo: 0 - payments.filter(counts).reduce((sum, p) => sum + owedDelta(p), 0),
  };
}

const HOW = { cash: "cash", pos: "card at the hospital", transfer: "bank transfer", deposit: "your deposit", hmo: "your HMO", payment_link: "online payment" };
export const howPaid = (p) => HOW[p.funding] || "payment";

/**
 * Every charge, payment and balance from one day to another.
 * label({ invoice, line, charge }) names a service, so private ones can be hidden.
 */
export function buildStatement({ charges, invoices, payments, from, to, label }) {
  const chargeById = new Map(charges.map((c) => [c.id, c]));
  const onInvoice = new Set();
  const rows = [];

  for (const invoice of invoices) {
    if (invoice.status === "void") continue;
    for (const line of invoice.lines || []) {
      const charge = chargeById.get(line.charge_id);
      if (charge) onInvoice.add(charge.id);
      const mine = num(line.line_total_kobo);
      rows.push({ at: charge?.posted_at || invoice.issued_at || invoice.created_date, kind: "charge", text: label({ invoice, line, charge }), ref: invoice.invoice_number, full_kobo: num(line.list_total_kobo) || mine, covered_kobo: num(line.covered_kobo), owed: mine, deposit: 0 });
    }
    if (num(invoice.discount_kobo) > 0) {
      rows.push({ at: invoice.discount_approved_at || invoice.issued_at || invoice.created_date, kind: "discount", text: "Discount", ref: invoice.invoice_number, full_kobo: 0, covered_kobo: 0, owed: -num(invoice.discount_kobo), deposit: 0 });
    }
  }
  // Paid for in full by an HMO, employer or package: nothing owed, still listed.
  for (const charge of charges) {
    if (charge.status === "reversed" || charge.invoice_id || onInvoice.has(charge.id)) continue;
    rows.push({ at: charge.posted_at || charge.created_date, kind: "charge", text: label({ charge }), ref: "", full_kobo: num(charge.amount_kobo), covered_kobo: num(charge.amount_kobo), owed: 0, deposit: 0 });
  }
  const deposits = depositIds(payments);
  for (const p of payments) {
    if (!counts(p)) continue;
    const text = p.type === "refund" ? "Refund" : p.type === "deposit" ? `Deposit, ${howPaid(p)}` : `Paid by ${howPaid(p)}`;
    rows.push({ at: p.received_at || p.created_date, kind: p.type, text, ref: p.receipt_number || "", full_kobo: 0, covered_kobo: 0, amount_kobo: num(p.amount_kobo), owed: owedDelta(p), deposit: depositDelta(p, deposits) });
  }

  rows.sort((a, b) => a.at.localeCompare(b.at));
  const opening = { owed_kobo: 0, deposit_kobo: 0 };
  for (const r of rows) {
    if (dayOf(r.at) >= from) continue;
    opening.owed_kobo += r.owed;
    opening.deposit_kobo += r.deposit;
  }
  const running = { ...opening };
  const shown = rows
    .filter((r) => dayOf(r.at) >= from && dayOf(r.at) <= to)
    .map((r) => {
      running.owed_kobo += r.owed;
      running.deposit_kobo += r.deposit;
      return { ...r, owed_after_kobo: running.owed_kobo, deposit_after_kobo: running.deposit_kobo };
    });
  return { opening, rows: shown, closing: running };
}

// Only the gateway's signed message makes this "paid". Coming back from the
// checkout page only starts the clock.
export function attemptState(row, now) {
  if (row.status === "verified") return "paid";
  if (row.status === "processing") return "confirming";
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "rejected") return "failed";
  if (!row.returned_at) return "started";
  return now - Date.parse(row.returned_at) >= CONFIRM_MINUTES * 60_000 ? "unconfirmed" : "confirming";
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

export function packageItems(pkg, charges) {
  const mine = charges.filter((c) => c.package_id === pkg.id && c.status !== "reversed");
  return (pkg.items || []).map((item) => {
    const used = mine.filter((c) => c.package_code === item.code).reduce((sum, c) => sum + (num(c.quantity) || 1), 0);
    return { ...item, used, remaining: Math.max(0, item.quantity - used) };
  });
}

// The first live package that still has enough of this service.
export function coveringPackage(packages, charges, codes, quantity, day) {
  for (const pkg of packages) {
    if (pkg.status !== "active" || pkg.valid_from > day || pkg.valid_to < day) continue;
    const item = packageItems(pkg, charges).find((i) => codes.includes(i.code) && i.remaining >= quantity);
    if (item) return { pkg, code: item.code };
  }
  return null;
}

export function addMonths(day, months) {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

// Equal monthly parts; the odd kobo go on the first.
export function splitInstalments(price, count, firstDay) {
  const each = Math.floor(price / count);
  return Array.from({ length: count }, (_, i) => ({ number: i + 1, due_date: addMonths(firstDay, i), amount_kobo: i === 0 ? price - each * (count - 1) : each }));
}

// ---------------------------------------------------------------------------
// Card numbers are never kept, not even typed into a note by mistake
// ---------------------------------------------------------------------------

// Sixteen to nineteen digits, together or in fours. Lists of readings, phone
// numbers and long bank references are not in that shape.
const CARD_SHAPE = /(?<![\d.])\d{4}(?:[\s-]{0,2}\d{4}){3}(?:[\s-]{0,2}\d{1,3})?(?!\d)/g;
const CARD_START = /^(4|5[1-5]|2[2-7]|506|507|65)/;

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2) n = n > 4 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

export const looksLikeCard = (text) =>
  (String(text || "").match(CARD_SHAPE) || []).map((run) => run.replace(/\D/g, "")).some((digits) => CARD_START.test(digits) && luhn(digits));

// Looks through everything typed into a form. Ids, codes and file links are
// made by machines and can look like anything.
const MACHINE_KEY = /(id|ids|uri|url|token|code|cursor|scanned|password|secret)$/i;
export function hasCardNumber(value, key = "") {
  if (typeof value === "string") return !MACHINE_KEY.test(key) && looksLikeCard(value);
  if (Array.isArray(value)) return value.some((item) => hasCardNumber(item, key));
  return !!value && typeof value === "object" && Object.entries(value).some(([name, item]) => hasCardNumber(item, name));
}
