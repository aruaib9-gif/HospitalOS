// node --test tests/release.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { documentValid, hasActiveContent, publicCheck, sniffType } from "../src/lib/portal/documentCore.js";
import { shapeMedicines } from "../src/lib/portal/medicineCore.js";
import { DEFAULT_SETTING } from "../src/lib/portal/portalCore.js";
import { RELEASE_DEFAULT, chaseDue, decideRelease, labIsNormal, shapeResults, statusAfterCorrection, statusFor } from "../src/lib/portal/releaseCore.js";

const DAY = "2026-12-26";
const rules = RELEASE_DEFAULT;
const lab = (over) => ({ source: "lab", code: "58410-2", name: "Full blood count", normal: true, critical: false, text: "", ...over });
const text = (value) => JSON.stringify(value);

test("a normal result is automatic, after the delay", () => {
  const decision = decideRelease(lab(), rules);
  assert.equal(decision.category, "auto");
  assert.equal(statusFor(decision, rules), "scheduled");
  assert.equal(statusFor(decision, { ...rules, auto_hours: 0 }), "released");
});

test("abnormal and critical results wait for a clinician", () => {
  assert.equal(statusFor(decideRelease(lab({ name: "Potassium", normal: false, critical: true }), rules), rules), "held");
  assert.equal(decideRelease(lab({ normal: false }), rules).category, "clinician");
});

test("sensitive tests wait whatever the result, and HIV cannot be made automatic", () => {
  for (const name of ["HIV screening (rapid)", "Hepatitis B surface antigen", "Hepatitis C antibody", "VDRL", "Urine pregnancy test (hCG)", "Histopathology", "PSA", "CA 125", "Haemoglobin genotype", "Urine drug screen", "Psychiatric assessment"]) {
    assert.equal(decideRelease(lab({ name }), rules).category, "clinician", name);
  }
  assert.equal(decideRelease({ ...lab(), source: "imaging", name: "Obstetric ultrasound (early)" }, rules).category, "clinician");
  const loose = { ...rules, categories: [{ key: "lab:75622-1", category: "auto" }, { key: "lab:5196-1", category: "auto" }] };
  assert.equal(decideRelease(lab({ code: "75622-1", name: "HIV screening (rapid)" }), loose).category, "clinician");
  assert.equal(decideRelease(lab({ code: "5196-1", name: "Hepatitis B surface antigen" }), loose).category, "auto");
});

test("never means collect in person", () => {
  const decision = decideRelease(lab(), { ...rules, categories: [{ key: "lab:58410-2", category: "never" }] });
  assert.equal(statusFor(decision, rules), "collect");
});

test("a report that mentions cancer always waits", () => {
  for (const words of ["Suspected malignancy", "Spiculated mass", "No evidence of metastasis", "Lymphoma"]) {
    assert.equal(decideRelease({ ...lab({ text: words }), source: "imaging", name: "CT chest" }, rules).category, "clinician", words);
  }
  assert.equal(decideRelease({ ...lab({ text: "Clear lung fields. Heart size normal." }), source: "imaging", name: "Chest X-ray" }, rules).category, "auto");
});

test("normal is never assumed", () => {
  const number = { flag: "normal", value: "4.1", numeric: 4.1, low: 3.5, high: 5.1 };
  assert.equal(labIsNormal(number), true);
  assert.equal(labIsNormal({ ...number, low: null, high: null }), false);
  assert.equal(labIsNormal({ ...number, comment: "Repeat advised" }), false);
  const words = { flag: "normal", numeric: null, low: null, high: null };
  assert.equal(labIsNormal({ ...words, value: "All counts in range" }), false);
  assert.equal(labIsNormal({ ...words, value: "All counts in range", confirmed: true }), true);
  for (const value of ["Positive", "Reactive", "MP ++", "Heavy growth of E. coli", "AFB detected"]) assert.equal(labIsNormal({ ...words, value, confirmed: true }), false, value);
  for (const value of ["Non-reactive", "Not detected", "No parasites detected", "No growth of pathogens", "Negative"]) assert.equal(labIsNormal({ ...words, value, confirmed: true }), true, value);
});

test("corrections", () => {
  const hold = decideRelease(lab({ name: "Potassium", normal: false }), rules);
  const next = { source: "lab", numeric: true, critical: false, flag: "high" };
  const seen = { status: "released", how: "clinician", flag: "high" };
  assert.equal(statusAfterCorrection(seen, hold, next, rules), "released");
  assert.equal(statusAfterCorrection({ ...seen, flag: "low" }, hold, next, rules), "held");
  assert.equal(statusAfterCorrection({ ...seen, how: "auto", flag: "normal" }, hold, next, rules), "held");
  assert.equal(statusAfterCorrection(seen, hold, { ...next, critical: true }, rules), "held");
  assert.equal(statusAfterCorrection(seen, decideRelease(lab(), rules), next, rules), "released");
  assert.equal(statusAfterCorrection({ status: "held" }, decideRelease(lab(), rules), next, rules), "scheduled");
});

test("reminders at 7 days, escalation at 14", () => {
  const now = Date.parse("2026-12-26T06:00:00Z");
  const row = (days, over) => ({ status: "held", held_at: new Date(now - days * 86_400_000).toISOString(), ...over });
  assert.equal(chaseDue(row(6), rules, now), "");
  assert.equal(chaseDue(row(7), rules, now), "remind");
  assert.equal(chaseDue(row(8, { reminded_at: "x" }), rules, now), "");
  assert.equal(chaseDue(row(14, { reminded_at: "x" }), rules, now), "escalate");
  assert.equal(chaseDue(row(15, { escalated_at: "x" }), rules, now), "");
});

const me = { relation: "self", scope: "full", birth_date: "1990-01-01" };
const view = { day: DAY, setting: { ...DEFAULT_SETTING, confirmed_at: "2026-01-01" }, clinicNames: [], fresh: true, hideSensitive: false, explanations: {}, images: false };
const row = (id, status, over) => ({ id: `r${id}`, source: "lab", order_id: id, code: "2823-3", name: "Potassium", visit_date: "2026-12-20", status, normal: true, how: "auto", ...over });
const order = (id, over) => ({ id, status: "released", encounter_id: "e1", test_code: "2823-3", result_value: "4.1", result_unit: "mmol/L", result_flag: "normal", released_at: `2026-12-2${id}T10:00:00Z`, ...over });
const raw = {
  encounters: [{ id: "e1", department: "General" }],
  appointments: [],
  imaging: [],
  reports: [],
  addenda: [],
  orders: [order("1"), order("2", { result_value: "6.9", result_flag: "critical_high" }), order("3", { test_code: "75622-1", result_value: "SECRET" }), order("4", { result_value: "4.4" }), order("5", { entered_in_error: true, result_value: "9.9" })],
  releases: [row("1", "released"), row("2", "held"), row("3", "held", { name: "HIV screening", sensitive: true }), row("4", "released", { corrected_at: "2026-12-24T10:00:00Z" }), row("5", "released")],
};

test("held results show no name and no value", () => {
  const seen = shapeResults(me, raw, view);
  assert.deepEqual(seen.results.map((r) => r.id), ["r4", "r1"]);
  assert.deepEqual(seen.waiting, [{ id: "discuss:2026-12-20", kind: "discuss", date: "2026-12-20", count: 2 }]);
  assert.doesNotMatch(text(seen), /HIV|SECRET|6\.9|9\.9/);
  assert.equal(seen.results[0].corrected_on, "2026-12-24");
  assert.equal(seen.results[0].trend.length, 2);
});

test("a result with no release row is not shown", () => {
  assert.equal(shapeResults(me, { ...raw, releases: [] }, view).results.length, 0);
});

test("only a full-scope person gets results", () => {
  for (const scope of ["appointments", "appointments_bills"]) {
    const seen = shapeResults({ relation: "caregiver", scope }, raw, view);
    assert.equal(seen.results.length + seen.waiting.length, 0);
  }
});

test("a released private result needs a fresh sign-in, and a parent never sees it", () => {
  const open = { ...raw, releases: [row("3", "released", { name: "HIV screening", sensitive: true })] };
  assert.match(text(shapeResults(me, open, view)), /HIV/);
  assert.doesNotMatch(text(shapeResults(me, open, { ...view, fresh: false })), /HIV|SECRET/);
  const parent = shapeResults({ relation: "parent", scope: "full", birth_date: "2012-06-01" }, open, view);
  assert.equal(parent.results.length + parent.waiting.length, 0);
});

test("medicines: current, stopped, owed, repeat", () => {
  const drug = (id, over) => ({ id, status: "dispensed", drug_name: "Amlodipine 5 mg", dose_value: 1, dose_unit: "tablet", route: "PO", frequency: "OD", duration_days: 30, signed_at: "2026-12-10T10:00:00Z", dispensed_at: "2026-12-10T12:00:00Z", encounter_id: "e1", repeatable: true, ...over });
  const base = { encounters: raw.encounters, appointments: [], dispenses: [{ id: "d1", order_id: "a", status: "completed", completed_at: "2026-12-10T12:00:00Z", quantity_total: 30, items: [{ brand_name: "Norvasc" }] }], repeats: [] };
  const seen = shapeMedicines(me, { ...base, orders: [drug("a"), drug("b", { status: "stopped", stopped_at: "2026-12-12T10:00:00Z" }), drug("c", { status: "partially_dispensed", quantity_owed: 10 }), drug("d", { status: "draft" }), drug("e", { dispensed_at: "2026-10-01T10:00:00Z" })] }, view);
  assert.deepEqual(seen.medicines.map((m) => m.state), ["current", "stopped", "current", "finished"]);
  assert.equal(seen.medicines[0].brand, "Norvasc");
  assert.deepEqual(seen.medicines.map((m) => m.can_repeat), [true, false, true, true]);
  assert.equal(seen.medicines[2].owed, 10);
  const asked = shapeMedicines(me, { ...base, orders: [drug("a")], repeats: [{ order_id: "a", status: "requested", requested_at: "2026-12-20" }] }, view);
  assert.equal(asked.medicines[0].can_repeat, false);
  const replaced = shapeMedicines(me, { ...base, orders: [drug("a"), drug("n", { repeat_of: "a" })], repeats: [{ order_id: "a", status: "collected", requested_at: "2026-12-20" }] }, view).medicines;
  assert.deepEqual(replaced.map((m) => [m.state, m.can_repeat]), [["finished", false], ["current", true]]);
  assert.equal(shapeMedicines({ relation: "caregiver", scope: "appointments" }, { ...base, orders: [drug("a")] }, view).medicines.length, 0);
  assert.doesNotMatch(text(shapeMedicines(me, { ...base, orders: [drug("a", { drug_name: "Tenofovir", atc_code: "J05AF07" })] }, { ...view, fresh: false })), /Tenofovir/);
});

test("an employer learns four things only", () => {
  const doc = { kind: "fitness_certificate", status: "signed", signed_at: "2026-12-01T09:00:00Z", valid_to: "2027-01-01", body: "Asthma", patient_id: "p" };
  assert.deepEqual(publicCheck(doc, "Ngozi Test", DAY), { name: "Ngozi Test", date: "2026-12-01", kind: "Fitness certificate", valid: true });
  assert.equal(documentValid({ ...doc, status: "revoked" }, DAY), false);
  assert.equal(documentValid({ ...doc, valid_to: "2026-12-25" }, DAY), false);
});

test("uploads are judged by their contents", () => {
  const bytes = (s) => new TextEncoder().encode(s);
  assert.equal(sniffType(bytes("%PDF-1.7 ...")), "application/pdf");
  assert.equal(sniffType(bytes("MZ......")), "");
  assert.equal(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(hasActiveContent(bytes("%PDF-1.7 /OpenAction << /S /JavaScript >>")), true);
  assert.equal(hasActiveContent(bytes("%PDF-1.7 /Type /Page")), false);
});