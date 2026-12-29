// node --test tests/bills.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountTotals, addMonths, allocate, attemptState, buildStatement, coveringPackage, depositBalance, invoiceState, hasCardNumber, looksLikeCard, packageItems, splitInstalments } from "../src/lib/hospital/accountCore.js";
import { billPrivacy, shapeAccount, statementLabel } from "../src/lib/portal/billCore.js";
import { DEFAULT_SETTING } from "../src/lib/portal/portalCore.js";

const DAY = "2026-12-26";
const NOW = Date.parse(`${DAY}T12:00:00Z`);
const setting = { ...DEFAULT_SETTING, confidential_clinic_ids: ["sh"], confirmed_at: "2026-01-01" };
const view = { day: DAY, setting, clinicNames: ["Sexual Health"], fresh: true, hideSensitive: false, now: NOW };
const me = { relation: "self", scope: "full", birth_date: "1990-01-01", name: "Ngozi Test" };
const parent = { relation: "parent", scope: "appointments_bills", birth_date: "2012-06-01", name: "Ada Test" };
const empty = { encounters: [], appointments: [], charges: [], invoices: [], payments: [], refunds: [], attempts: [], packages: [], instalments: [], imaging: [] };
const text = (value) => JSON.stringify(value);

const hmo = {
  ...empty,
  encounters: [{ id: "e1", department: "General" }],
  charges: [{ id: "c1", encounter_id: "e1", invoice_id: "i1", service_name: "Scan", service_code: "US", quantity: 1, amount_kobo: 2_000_000, covered_kobo: 1_800_000, patient_kobo: 200_000, payer_name: "Hygeia HMO", status: "billed", posted_at: "2026-12-20T09:00:00Z" }],
  invoices: [{ id: "i1", encounter_id: "e1", invoice_number: "INV-1", status: "open", total_kobo: 200_000, balance_kobo: 200_000, paid_kobo: 0, issued_at: "2026-12-20T09:00:00Z", lines: [{ charge_id: "c1", code: "US", name: "Scan", quantity: 1, line_total_kobo: 200_000, list_total_kobo: 2_000_000, covered_kobo: 1_800_000 }] }],
};

test("10% co-pay on N20,000: N2,000 from the patient, N18,000 from the HMO", () => {
  const [bill] = shapeAccount(me, hmo, view).bills;
  assert.equal(bill.balance_kobo, 200_000);
  assert.deepEqual([bill.lines[0].full_kobo, bill.lines[0].me_kobo, bill.lines[0].covered_kobo, bill.lines[0].covered_by], [2_000_000, 200_000, 1_800_000, "Hygeia HMO"]);
});

test("a confidential visit is a generic line for a parent, everywhere", () => {
  const raw = { ...hmo, encounters: [{ id: "e1", department: "Sexual Health" }], imaging: [{ id: "o", encounter_id: "e1", procedure_name: "Pelvic scan", preauth_status: "pending" }] };
  const seen = shapeAccount(parent, raw, view);
  assert.equal(seen.bills[0].lines[0].name, "Clinic services");
  assert.equal(seen.bills[0].balance_kobo, 200_000);
  assert.doesNotMatch(text(seen), /Scan|Pelvic|Sexual/);
  const rows = buildStatement({ ...raw, from: "2026-12-01", to: DAY, label: statementLabel(billPrivacy(parent, raw, view)) }).rows;
  assert.equal(rows[0].text, "Clinic services");
});

test("private tests need a fresh sign-in", () => {
  const raw = { ...hmo, charges: [{ ...hmo.charges[0], service_name: "HIV screening", service_code: "75622-1" }] };
  assert.match(text(shapeAccount(me, raw, view).bills), /HIV/);
  const later = shapeAccount(me, raw, { ...view, fresh: false });
  assert.doesNotMatch(text(later), /HIV|Scan/);
  assert.equal(later.lock, "confirm");
  assert.doesNotMatch(text(shapeAccount({ relation: "caregiver", scope: "appointments_bills", birth_date: "1950-01-01", name: "x" }, raw, view)), /HIV/);
});

test("a private package never names itself to a parent", () => {
  const raw = { ...empty, packages: [{ id: "p", name: "Antenatal care", confidential: true, items: [{ code: "a", name: "ANC visit", quantity: 8 }], status: "active", valid_to: "2027-06-01", price_kobo: 100 }], instalments: [{ id: "n1", package_id: "p", number: 1, due_date: DAY, amount_kobo: 100, invoice_id: "i", status: "raised" }], invoices: [{ id: "i", encounter_id: "", invoice_number: "INV-2", status: "open", total_kobo: 100, balance_kobo: 100, issued_at: DAY, lines: [{ name: "Antenatal care, instalment 1 of 1", line_total_kobo: 100, package_id: "p" }] }] };
  assert.doesNotMatch(text(shapeAccount(parent, raw, view)), /Antenatal|ANC/);
  assert.match(text(shapeAccount(me, raw, view)), /Antenatal/);
});

test("eight visits, three used: five remain, with the next instalment", () => {
  const pkg = { id: "p", name: "Antenatal care", items: [{ code: "visit:ANC", name: "ANC visit", quantity: 8 }], status: "active", valid_from: "2026-10-01", valid_to: "2027-07-01", price_kobo: 30_000 };
  const use = (id, status = "paid") => ({ id, package_id: "p", package_code: "visit:ANC", package_name: "Antenatal care", quantity: 1, amount_kobo: 0, status, encounter_id: id, service_name: "ANC visit", posted_at: "2026-11-01T09:00:00Z" });
  const charges = [use("1"), use("2"), use("3"), use("4", "reversed")];
  const paidBill = { id: "i1", encounter_id: "", invoice_number: "INV-3", status: "paid", total_kobo: 10_000, balance_kobo: 0, issued_at: "2026-10-01", lines: [] };
  const instalments = [1, 2, 3].map((n) => ({ id: `n${n}`, package_id: "p", number: n, due_date: addMonths("2026-11-05", n), amount_kobo: 10_000, status: n === 1 ? "raised" : "planned", invoice_id: n === 1 ? "i1" : "" }));
  const [seen] = shapeAccount(me, { ...empty, charges, invoices: [paidBill], packages: [pkg], instalments }, view).packages;
  assert.deepEqual([seen.items[0].used, seen.items[0].remaining], [3, 5]);
  assert.deepEqual([seen.next.due_date, seen.next.amount_kobo, seen.balance_kobo], ["2027-01-05", 10_000, 20_000]);
  assert.equal(coveringPackage([pkg], charges, ["visit:ANC"], 1, DAY).code, "visit:ANC");
  assert.equal(coveringPackage([pkg], charges, ["visit:ANC"], 6, DAY), null);
  assert.equal(coveringPackage([pkg], charges, ["visit:ANC"], 1, "2027-07-02"), null);
  assert.equal(packageItems(pkg, [])[0].remaining, 8);
});

test("instalments add up to the kobo and keep the day of the month", () => {
  const parts = splitInstalments(100_000, 3, "2027-01-31");
  assert.equal(parts.reduce((sum, p) => sum + p.amount_kobo, 0), 100_000);
  assert.deepEqual(parts.map((p) => p.due_date), ["2027-01-31", "2027-02-28", "2027-03-31"]);
});

test("money goes to bills in order and the rest is a deposit", () => {
  const bills = [{ id: "a", balance_kobo: 300 }, { id: "b", balance_kobo: 500 }];
  assert.deepEqual(allocate(1000, bills), [{ invoice_id: "a", amount_kobo: 300 }, { invoice_id: "b", amount_kobo: 500 }, { invoice_id: "", amount_kobo: 200 }]);
  assert.deepEqual(allocate(400, bills), [{ invoice_id: "a", amount_kobo: 300 }, { invoice_id: "b", amount_kobo: 100 }]);
  assert.deepEqual(allocate(400, [{ id: "a", balance_kobo: 0 }]), [{ invoice_id: "", amount_kobo: 400 }]);
});

const ledger = {
  charges: hmo.charges,
  invoices: [{ ...hmo.invoices[0], total_kobo: 190_000, discount_kobo: 10_000, balance_kobo: 90_000, status: "part_paid" }, { id: "v", status: "void", lines: [{ name: "x", line_total_kobo: 5 }] }],
  payments: [
    { id: "d", type: "deposit", funding: "cash", amount_kobo: 100_000, received_at: "2026-12-19T09:00:00Z", status: "verified" },
    { id: "s1", type: "settlement", funding: "deposit", invoice_id: "i1", amount_kobo: 60_000, received_at: "2026-12-21T09:00:00Z", status: "verified" },
    { id: "s2", type: "settlement", funding: "payment_link", invoice_id: "i1", amount_kobo: 50_000, received_at: "2026-12-22T09:00:00Z", status: "verified" },
    { id: "r1", type: "refund", funding: "cash", invoice_id: "i1", reversal_of: "s2", amount_kobo: 10_000, received_at: "2026-12-23T09:00:00Z", status: "verified" },
    { id: "r2", type: "refund", funding: "cash", invoice_id: "", reversal_of: "d", amount_kobo: 15_000, received_at: "2026-12-23T10:00:00Z", status: "verified" },
    { id: "t", type: "settlement", funding: "transfer", invoice_id: "", amount_kobo: 999, received_at: "2026-12-23T10:00:00Z", status: "pending" },
  ],
};

test("a statement ends on the cashier's own figures, whatever period is chosen", () => {
  const label = ({ line }) => line.name;
  const totals = accountTotals(ledger);
  assert.equal(depositBalance(ledger.payments), 25_000);
  assert.deepEqual(invoiceState(ledger.invoices[0], ledger.payments), { paid_kobo: 100_000, balance_kobo: 90_000, status: "part_paid" });
  for (const from of ["2026-12-01", "2026-12-22", "2026-12-26"]) {
    const s = buildStatement({ ...ledger, from, to: DAY, label });
    assert.deepEqual(s.closing, { owed_kobo: totals.outstanding_kobo, deposit_kobo: 25_000 }, from);
  }
  assert.equal(buildStatement({ ...ledger, from: "2026-12-22", to: DAY, label }).opening.owed_kobo, 130_000);
  assert.equal(totals.paid_kobo, 100_000);
});

test("coming back from checkout is never paid", () => {
  const at = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
  assert.equal(attemptState({ status: "pending", returned_at: "" }, NOW), "started");
  assert.equal(attemptState({ status: "pending", returned_at: at(29) }, NOW), "confirming");
  assert.equal(attemptState({ status: "pending", returned_at: at(30) }, NOW), "unconfirmed");
  assert.equal(attemptState({ status: "verified", returned_at: at(1) }, NOW), "paid");
  const raw = { ...hmo, attempts: [{ id: "g", status: "pending", returned_at: at(5), invoice_ids: ["i1"], amount_kobo: 200_000, reference: "HP-1" }] };
  const seen = shapeAccount(me, raw, view);
  assert.equal(seen.bills[0].confirming, true);
  assert.equal(seen.bills[0].balance_kobo, 200_000);
});

test("one checkout for two bills is one receipt, with the payer's name", () => {
  const part = (id, invoice_id, n) => ({ id, gateway_id: "g", gateway_line: n, invoice_id, type: "settlement", funding: "payment_link", amount_kobo: 100, receipt_number: "RCP-000009", reference: "HP-1", payer_name: "Mama Test", status: "verified", received_at: DAY });
  const { receipts } = shapeAccount(me, { ...empty, invoices: [{ id: "a", invoice_number: "INV-1", status: "paid" }, { id: "b", invoice_number: "INV-2", status: "paid" }], payments: [part("1", "a", 0), part("2", "b", 1)] }, view);
  assert.equal(receipts.length, 1);
  assert.deepEqual([receipts[0].total_kobo, receipts[0].payer, receipts[0].lines.length], [200, "Mama Test", 2]);
});

test("card numbers are caught, bank references are not", () => {
  assert.equal(looksLikeCard("paid with 4111 1111 1111 1111"), true);
  assert.equal(looksLikeCard("5061-0201-1111-1111-119"), false);
  assert.equal(looksLikeCard("5555555555554444"), true);
  assert.equal(looksLikeCard("000013261226190300123456789012"), false);
  assert.equal(looksLikeCard("08031234567"), false);
});

test("card numbers are found in any typed field, but not in phones, readings, ids or links", () => {
  assert.equal(hasCardNumber({ body: "my card is 4111-1111-1111-1111 thanks" }), true);
  assert.equal(hasCardNumber({ lines: [{ note: "5555555555554444" }] }), true);
  assert.equal(hasCardNumber({ phone: "+2348031234567", notes: "BP 45 50 55 60 65 70 75 80" }), false);
  assert.equal(hasCardNumber({ patientId: "4111111111111111", fileUri: "/f/4111111111111111" }), false);
});

test("an instalment that is being confirmed cannot be paid again, and a lost payment names its reference on the bill", () => {
  const raw = {
    ...empty,
    packages: [{ id: "p", name: "ANC", status: "active", items: [], price_kobo: 200 }],
    instalments: [{ id: "n", package_id: "p", number: 1, due_date: "2026-01-01", amount_kobo: 200, status: "planned", invoice_id: "" }],
    invoices: [{ id: "a", invoice_number: "INV-1", status: "open", total_kobo: 100, balance_kobo: 100, issued_at: DAY, lines: [] }],
    attempts: [
      { id: "1", status: "pending", instalment_id: "n", invoice_ids: [], reference: "HP-N", amount_kobo: 200, returned_at: new Date(view.now - 60_000).toISOString() },
      { id: "2", status: "pending", invoice_ids: ["a"], reference: "HP-A", amount_kobo: 100, returned_at: new Date(view.now - 31 * 60_000).toISOString() },
    ],
  };
  const { packages, bills } = shapeAccount(me, raw, view);
  assert.equal(packages[0].next.confirming, true);
  assert.deepEqual([bills[0].confirming, bills[0].unconfirmed, bills[0].balance_kobo], [false, "HP-A", 100]);
});
