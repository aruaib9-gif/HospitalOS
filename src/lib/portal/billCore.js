// Bills, packages and receipts as the patient or their carer sees them.
// Pure: the server passes everything through here before it leaves.
import { accountTotals, attemptState, counts, depositBalance, howPaid, isOpen, packageItems } from "../hospital/accountCore.js";
import { privacyRules } from "./portalCore.js";

export const GENERIC = "Clinic services";
const num = (value) => Number(value) || 0;
const sum = (rows, key) => rows.reduce((total, row) => total + num(row[key]), 0);

/**
 * raw: { encounters, appointments, charges, invoices, payments, refunds, attempts, packages, instalments, imaging }
 * Returns hide(...) for one charge or invoice, plus the lock to offer.
 */
export function billPrivacy(person, raw, view) {
  const orders = raw.charges.map((c) => ({ test_code: c.service_code, encounter_id: c.encounter_id, invoice_id: c.invoice_id }));
  const rules = privacyRules(person, { ...raw, orders }, view);
  const privatePackages = new Set(raw.packages.filter((p) => p.confidential).map((p) => p.id));
  const hidden = (isPrivate) => (rules.parentGate ? rules.listUnknown || isPrivate : isPrivate && !rules.opensSensitive);
  return {
    rules,
    hidePackage: (p) => hidden(!!p.confidential),
    hideInvoice: (i) => hidden(rules.invoicePrivate(i) || (i.lines || []).some((l) => privatePackages.has(l.package_id))),
    hideCharge: (c) => hidden(rules.orderPrivate({ test_code: c.service_code, encounter_id: c.encounter_id }) || privatePackages.has(c.package_id)),
    hideVisit: (encounterId) => hidden(rules.visitPrivate(encounterId)),
  };
}

export function statementLabel(privacy) {
  return ({ invoice, line, charge }) => {
    if (invoice ? privacy.hideInvoice(invoice) : privacy.hideCharge(charge)) return GENERIC;
    return charge?.service_name || line.name;
  };
}

function invoiceLine(invoice, line, charge) {
  const mine = num(line.line_total_kobo);
  const covered = num(line.covered_kobo);
  const quantity = num(line.quantity) || 1;
  const full = num(line.list_total_kobo) || mine;
  return {
    name: charge?.service_name || line.name,
    quantity,
    unit_kobo: Math.round(full / quantity),
    full_kobo: full,
    me_kobo: mine,
    covered_kobo: covered,
    covered_by: covered ? charge?.payer_name || invoice.hmo_name || "your cover" : "",
    status: num(invoice.balance_kobo) > 0 ? "due" : "paid",
    claimed: charge?.status === "claimed",
  };
}

function coveredLine(charge) {
  const full = num(charge.amount_kobo);
  const quantity = num(charge.quantity) || 1;
  return {
    name: charge.service_name,
    quantity,
    unit_kobo: Math.round(full / quantity),
    full_kobo: full,
    me_kobo: 0,
    covered_kobo: full,
    covered_by: charge.package_id ? charge.package_name || "your package" : charge.payer_name || "your cover",
    status: "covered",
    claimed: charge.status === "claimed",
  };
}

// One bill per visit. A bill raised at the desk with no visit stands alone.
export function shapeBills(raw, privacy) {
  const chargeById = new Map(raw.charges.map((c) => [c.id, c]));
  const groups = new Map();
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { id: key, invoices: [], charges: [] });
    return groups.get(key);
  };
  for (const i of raw.invoices) if (i.status !== "void") group(i.encounter_id || `i-${i.id}`).invoices.push(i);
  for (const c of raw.charges) if (!c.invoice_id && c.status !== "reversed") group(c.encounter_id || `c-${c.id}`).charges.push(c);

  return [...groups.values()]
    .map(({ id, invoices, charges }) => {
      const hidden = invoices.some(privacy.hideInvoice) || charges.some(privacy.hideCharge);
      const lines = [...invoices.flatMap((i) => (i.lines || []).map((l) => invoiceLine(i, l, chargeById.get(l.charge_id)))), ...charges.map(coveredLine)];
      const total = sum(invoices, "total_kobo");
      const balance = invoices.filter(isOpen).reduce((t, i) => t + num(i.balance_kobo), 0);
      const covered = sum(lines, "covered_kobo");
      const dates = [...invoices.map((i) => i.issued_at || i.created_date), ...charges.map((c) => c.posted_at || c.created_date)].filter(Boolean).sort();
      return {
        id,
        numbers: invoices.map((i) => i.invoice_number),
        invoice_ids: invoices.map((i) => i.id),
        at: dates[0] || "",
        lines: hidden ? [{ name: GENERIC, quantity: 1, unit_kobo: total + covered, full_kobo: total + covered, me_kobo: total, covered_kobo: covered, covered_by: covered ? "Cover or package" : "", status: balance > 0 ? "due" : "paid", claimed: false }] : lines,
        discount_kobo: hidden ? 0 : sum(invoices, "discount_kobo"),
        total_kobo: total,
        covered_kobo: covered,
        paid_kobo: total - balance,
        balance_kobo: balance,
        hidden,
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function shapePackages(raw, privacy) {
  const invoiceById = new Map(raw.invoices.map((i) => [i.id, i]));
  return raw.packages.map((p) => {
    const hidden = privacy.hidePackage(p);
    const instalments = raw.instalments
      .filter((i) => i.package_id === p.id && i.status !== "cancelled")
      .sort((a, b) => a.number - b.number)
      .map((i) => {
        const invoice = invoiceById.get(i.invoice_id);
        const left = invoice ? num(invoice.balance_kobo) : i.amount_kobo;
        return { id: i.id, number: i.number, due_date: i.due_date, amount_kobo: i.amount_kobo, left_kobo: left, bill_id: invoice ? `i-${invoice.id}` : "", state: invoice && left <= 0 ? "paid" : invoice ? "due" : "upcoming" };
      });
    return {
      id: p.id,
      name: hidden ? "Care package" : p.name,
      status: p.status,
      valid_to: p.valid_to,
      items: hidden ? [] : packageItems(p, raw.charges).map(({ name, quantity, used, remaining }) => ({ name, quantity, used, remaining })),
      hidden,
      price_kobo: p.price_kobo,
      balance_kobo: sum(instalments, "left_kobo"),
      instalments,
      next: instalments.find((i) => i.state !== "paid") || null,
    };
  });
}

// One checkout can pay several bills: that is one receipt with several lines.
export function shapeReceipts(raw, patientName) {
  const numberOf = new Map(raw.invoices.map((i) => [i.id, i.invoice_number]));
  const receipts = new Map();
  for (const p of raw.payments) {
    if (!counts(p) || p.type === "refund") continue;
    const id = p.gateway_id || p.id;
    const receipt = receipts.get(id) || { id, number: p.receipt_number || "", at: p.received_at || p.created_date, how: howPaid(p), reference: p.gateway_id ? p.reference : "", payer: p.payer_name || patientName, total_kobo: 0, lines: [] };
    receipt.total_kobo += num(p.amount_kobo);
    receipt.lines.push({ name: p.type === "deposit" ? "Deposit held for you" : `Bill ${numberOf.get(p.invoice_id) || ""}`.trim(), amount_kobo: num(p.amount_kobo) });
    receipts.set(id, receipt);
  }
  return [...receipts.values()].sort((a, b) => b.at.localeCompare(a.at));
}

const REFUND = { requested: "Being checked by the hospital", approved: "Approved. Waiting to be paid", rejected: "Not approved. Ask the cashier why", paid: "Paid back" };

export function shapeAccount(person, raw, view) {
  const privacy = billPrivacy(person, raw, view);
  const { rules } = privacy;
  const bills = shapeBills(raw, privacy);
  const packages = shapePackages(raw, privacy);
  const upcoming = packages.flatMap((p) => p.instalments.filter((i) => i.state === "upcoming").map((i) => ({ ...i, package_id: p.id, name: p.name }))).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const attempts = raw.attempts
    .map((a) => ({ id: a.id, amount_kobo: a.amount_kobo, reference: a.reference, at: a.returned_at || a.received_at, invoice_ids: a.invoice_ids || [], instalment_id: a.instalment_id || "", state: attemptState(a, view.now) }))
    .filter((a) => ["confirming", "unconfirmed"].includes(a.state));
  const confirming = new Set(attempts.filter((a) => a.state === "confirming").flatMap((a) => a.invoice_ids));
  const confirmingInstalments = new Set(attempts.filter((a) => a.state === "confirming" && a.instalment_id).map((a) => a.instalment_id));
  const markInstalment = (i) => ({ ...i, confirming: i.state !== "paid" && (confirmingInstalments.has(i.id) || (!!i.bill_id && confirming.has(i.bill_id.slice(2)))) });
  const lost = (b) => attempts.find((a) => a.state === "unconfirmed" && a.invoice_ids.some((id) => b.invoice_ids.includes(id)))?.reference || "";
  const somethingHidden = bills.some((b) => b.hidden) || packages.some((p) => p.hidden);

  return {
    summary: {
      due_kobo: accountTotals(raw).outstanding_kobo,
      deposit_kobo: depositBalance(raw.payments),
      package_kobo: sum(packages.filter((p) => p.status === "active"), "balance_kobo"),
    },
    bills: bills.map((b) => ({ ...b, confirming: b.balance_kobo > 0 && b.invoice_ids.some((id) => confirming.has(id)), unconfirmed: b.balance_kobo > 0 ? lost(b) : "" })),
    packages: packages.map((p) => ({ ...p, instalments: p.instalments.map(markInstalment), next: p.next && markInstalment(p.next) })),
    upcoming,
    attempts,
    receipts: shapeReceipts(raw, person.name),
    refunds: raw.refunds.map((r) => ({ id: r.id, amount_kobo: num(r.amount_kobo), at: r.paid_at || r.decided_at || r.requested_at, state: r.status, text: REFUND[r.status] || "Being checked by the hospital", receipt: r.receipt_number || "" })),
    approvals: raw.imaging.map((o) => ({ id: o.id, name: privacy.hideVisit(o.encounter_id) ? GENERIC : o.procedure_name || "Scan", state: o.preauth_status, by: o.hmo_name || "your HMO" })),
    lock: somethingHidden && !rules.parentGate ? rules.lock : "",
    notes: rules.parentGate ? ["Some services for young people are private and are not named here."] : [],
  };
}
