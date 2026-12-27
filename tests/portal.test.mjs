// node --test tests/portal.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTING, ageOn, birthdayAt, effectiveScope, formatCode, normalizeCode, proxyLive, sensitiveHidden, shapeRecord } from "../src/lib/portal/portalCore.js";

const DAY = "2026-12-26";
const setting = { ...DEFAULT_SETTING, confidential_clinic_ids: ["sh"], confirmed_at: "2026-01-01" };
const view = { day: DAY, setting, clinicNames: ["Sexual Health"], fresh: true, hideSensitive: false };
const raw = {
  encounters: [
    { id: "e1", department: "General", status: "completed" },
    { id: "e2", department: "Sexual Health", status: "completed" },
  ],
  appointments: [
    { id: "a1", clinic_id: "g", clinic_name: "General", encounter_id: "e1", status: "completed" },
    { id: "a2", clinic_id: "sh", clinic_name: "Sexual Health", encounter_id: "e2", status: "completed" },
  ],
  orders: [
    { id: "o1", test_code: "718-7", test_name: "Haemoglobin", status: "released", encounter_id: "e1", invoice_id: "i1" },
    { id: "o2", test_code: "5196-1", test_name: "Hepatitis B", status: "released", encounter_id: "e2", invoice_id: "i2" },
    { id: "o3", test_code: "75622-1", test_name: "HIV screening", status: "released", encounter_id: "e1", invoice_id: "i3" },
    { id: "o4", test_code: "2160-0", test_name: "Creatinine", status: "validated", encounter_id: "e1" },
  ],
  invoices: [
    { id: "i1", encounter_id: "e1", total_kobo: 100, status: "paid", lines: [{ name: "Haemoglobin", code: "718-7", line_total_kobo: 100 }] },
    { id: "i2", encounter_id: "e2", total_kobo: 200, status: "paid", lines: [{ name: "Hepatitis B", code: "5196-1", line_total_kobo: 200 }] },
    { id: "i3", encounter_id: "", total_kobo: 300, status: "paid", lines: [{ name: "HIV screening", code: "x", line_total_kobo: 300 }] },
    { id: "i4", encounter_id: "too-old", total_kobo: 400, status: "paid", lines: [{ name: "Old service", line_total_kobo: 400 }] },
  ],
};
const parentOf = (birth_date, scope = "full") => ({ relation: "parent", scope, birth_date });
const text = (value) => JSON.stringify(value);

test("ages turn on the birthday", () => {
  assert.equal(ageOn("2010-12-26", DAY), 16);
  assert.equal(ageOn("2010-12-27", DAY), 15);
  assert.equal(ageOn("", DAY), null);
  assert.equal(birthdayAt("2010-12-26", 18), "2028-12-26");
});

test("a parent's full access falls to appointments and bills on the 16th birthday", () => {
  const proxy = { type: "parent", scope: "full" };
  assert.equal(effectiveScope(proxy, "2010-12-27", DAY, setting), "full");
  assert.equal(effectiveScope(proxy, "2010-12-26", DAY, setting), "appointments_bills");
  assert.equal(effectiveScope({ ...proxy, youth_consent_at: "x" }, "2010-12-26", DAY, setting), "full");
  assert.equal(effectiveScope({ type: "parent", scope: "appointments" }, "2010-12-26", DAY, setting), "appointments");
  assert.equal(effectiveScope(proxy, "", DAY, setting), "appointments_bills");
});

test("a parent of a 14-year-old sees nothing of a confidential visit", () => {
  const seen = shapeRecord(parentOf("2012-06-01"), raw, view);
  assert.deepEqual(seen.appointments.map((a) => a.id), ["a1"]);
  assert.deepEqual(seen.visits.map((v) => v.id), ["e1"]);
  assert.doesNotMatch(text(seen), /Sexual|Hepatitis|HIV|Old service/);
  assert.equal(seen.notes.length, 1);
});

test("young person's agreement never opens confidential services", () => {
  assert.doesNotMatch(text(shapeRecord(parentOf("2009-01-01"), raw, view)), /Sexual|Hepatitis|HIV/);
});

test("a parent of a 12-year-old sees the visit", () => {
  assert.equal(shapeRecord(parentOf("2014-06-01"), raw, view).visits.length, 2);
});

test("until the list is confirmed, everything from 13 counts as confidential", () => {
  const seen = shapeRecord(parentOf("2012-06-01"), raw, { ...view, setting: { ...setting, confirmed_at: "" } });
  assert.equal(seen.appointments.length + seen.visits.length, 0);
});

test("scope limits what is returned", () => {
  const appointments = shapeRecord({ relation: "caregiver", scope: "appointments", birth_date: "1950-01-01" }, raw, view);
  assert.equal(appointments.visits.length, 0);
  const bills = shapeRecord({ relation: "caregiver", scope: "appointments_bills", birth_date: "1950-01-01" }, raw, view);
  assert.equal(bills.visits.length, 0);
});

test("an unverified person gets nothing", () => {
  const seen = shapeRecord({ relation: "self", scope: "full", unverified: true }, raw, view);
  assert.ok(Object.values(seen).every((list) => list.length === 0));
});

test("private details stay hidden for a while after a move", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  assert.equal(sensitiveHidden({ contact_changed_at: "2026-12-25T13:00:00Z" }, setting, now), true);
  assert.equal(sensitiveHidden({ contact_changed_at: "2026-12-25T11:00:00Z" }, setting, now), false);
});

test("proxies end on their date", () => {
  const p = { status: "active", valid_from: "2026-01-01", valid_to: DAY };
  assert.equal(proxyLive(p, DAY), true);
  assert.equal(proxyLive(p, "2026-12-27"), false);
  assert.equal(proxyLive({ ...p, status: "ended" }, DAY), false);
});

test("codes survive spacing and case, and nothing else", () => {
  assert.equal(normalizeCode("abcde-fghjk"), "ABCDEFGHJK");
  assert.equal(normalizeCode(" ABCDE FGHJK "), "ABCDEFGHJK");
  assert.equal(normalizeCode("ABCDE"), "");
  assert.equal(normalizeCode("ABCDE-FGHJ0"), "");
  assert.equal(formatCode("ABCDEFGHJK"), "ABCDE-FGHJK");
});