// node --test tests/service.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCopy, toFhir } from "../src/lib/portal/copyCore.js";
import { DEFAULT_SETTING } from "../src/lib/portal/portalCore.js";
import { canRequest, categoriesFor, isLate, retainUntil, seesConversation, urgentTerms, workingDue } from "../src/lib/portal/serviceCore.js";

test("urgent words are found however they are written", () => {
  for (const text of ["severe chest pain", "I can't breathe", "I can’t breathe", "cannot breathe well", "she is BLEEDING", "I want to kill myself", "thinking about suicide", "pain in my chest", "he dey bleed", "vomiting blood", "my baby is not moving", "she fainted", "having a fit", "chest dey pain me", "My waters have broken"]) assert.ok(urgentTerms(text).length, text);
});

test("ordinary messages are not marked", () => {
  for (const text of ["Can I move my appointment to Friday?", "My chest x-ray result", "When is my blood test ready?", "The bill is wrong", "Is this dress code a good fit?", "I need a refill of my medicine", "I am not able to come on Monday"]) assert.deepEqual(urgentTerms(text), [], text);
});

test("a hospital's own words count, accents or not", () => {
  assert.deepEqual(urgentTerms("Àyà ń dùn mí gan", ["aya n dun mi"]), ["aya n dun mi"]);
  assert.deepEqual(urgentTerms("hello", ["", "  "]), []);
});

test("reply time skips weekends and holidays", () => {
  assert.equal(workingDue("2026-12-24T09:00:00Z", 2), "2026-12-28T16:00:00.000Z"); // Thursday
  assert.equal(workingDue("2026-12-24T09:00:00Z", 2, ["2026-12-25", "2026-12-28"]), "2026-12-30T16:00:00.000Z");
  assert.equal(workingDue("2026-12-25T23:30:00Z", 1), "2026-12-28T16:00:00.000Z"); // already Saturday in Lagos
});

test("late only while the team owes an answer", () => {
  const row = { status: "open", waiting: true, due_at: "2026-12-26T16:00:00Z" };
  const now = Date.parse("2026-12-26T16:00:01Z");
  assert.equal(isLate(row, now), true);
  assert.equal(isLate({ ...row, waiting: false }, now), false);
  assert.equal(isLate({ ...row, status: "resolved" }, now), false);
});

const person = (relation, scope, extra = {}) => ({ relation, scope, unverified: false, birth_date: "1980-01-01", ...extra });

test("who may ask for data", () => {
  assert.equal(canRequest(person("self", "full")), true);
  assert.equal(canRequest(person("parent", "full")), true);
  assert.equal(canRequest(person("legal_authority", "full")), true);
  assert.equal(canRequest(person("caregiver", "full")), false);
  assert.equal(canRequest(person("parent", "appointments")), false);
  assert.equal(canRequest(person("legal_authority", "appointments_bills")), false);
  assert.equal(canRequest(person("self", "full", { unverified: true })), false);
});

test("a carer reads only their own conversations, within their access", () => {
  const mine = { started_by_id: "u1", category: "billing", confidential: false };
  assert.equal(seesConversation(person("self", "full"), "u9", mine, false), true);
  assert.equal(seesConversation(person("caregiver", "appointments_bills"), "u1", mine, false), true);
  assert.equal(seesConversation(person("caregiver", "appointments"), "u1", mine, false), false);
  assert.equal(seesConversation(person("caregiver", "full"), "u2", mine, false), false);
  assert.equal(seesConversation(person("parent", "full"), "u1", { ...mine, confidential: true }, true), false);
  assert.ok(!categoriesFor("appointments").includes("result"));
});

test("how long a record must be kept", () => {
  assert.equal(retainUntil({ birthDate: "1980-05-01", lastVisit: "2026-03-01", today: "2026-12-26", years: 10 }), "2036-03-01");
  assert.equal(retainUntil({ birthDate: "2020-05-01", lastVisit: "2026-03-01", today: "2026-12-26", years: 10 }), "2048-05-01");
  assert.equal(retainUntil({ birthDate: "", lastVisit: "", today: "2026-12-26", years: 10 }), "2036-12-26");
});

const raw = () => ({
  patient: { id: "p", mrn: "M1", given_name: "Ada", family_name: "Obi", sex: "female", birth_date: "2011-01-01" },
  encounters: [
    { id: "e1", department: "General", status: "completed", started_at: "2026-10-01T10:00:00Z", vitals: { pulse: 80 } },
    { id: "e2", department: "Family planning", status: "completed", started_at: "2026-11-01T10:00:00Z" },
  ],
  appointments: [],
  triage: [{ encounter_id: "e1", observations: [{ code: "8310-5", display: "Body temperature", unit: "Cel", value: 38 }] }],
  diagnoses: [{ id: "d1", encounter_id: "e1", display: "Malaria", code: "B54", type: "final", status: "active", recorded_at: "2026-10-01T10:00:00Z" }],
  notes: [
    { id: "n1", encounter_id: "e1", status: "amended", version: 1, signed_at: "2026-10-01T11:00:00Z", assessment: "First wording" },
    { id: "n2", encounter_id: "e1", status: "signed", version: 2, signed_at: "2026-10-02T11:00:00Z", assessment: "Second wording" },
    { id: "n3", encounter_id: "e2", status: "signed", version: 1, signed_at: "2026-11-01T11:00:00Z", assessment: "Secret visit" },
  ],
  allergies: [{ id: "a1", substance: "Penicillin", verification: "confirmed" }, { id: "a2", substance: "Wrong one", verification: "refuted" }],
  orders: [
    { id: "o1", encounter_id: "e1", status: "released", released_at: "2026-10-01T12:00:00Z", result_value: "12.1", result_unit: "g/dL", result_flag: "normal", test_code: "x" },
    { id: "o2", encounter_id: "e1", status: "released", released_at: "2026-10-01T12:00:00Z", result_value: "HELD-VALUE", test_code: "y" },
  ],
  imaging: [],
  reports: [],
  addenda: [],
  releases: [
    { id: "r1", source: "lab", order_id: "o1", status: "released", name: "Haemoglobin", code: "718-7" },
    { id: "r2", source: "lab", order_id: "o2", status: "held", name: "Serious test", code: "y" },
  ],
  drugs: [{ id: "m1", encounter_id: "e1", status: "dispensed", drug_name: "Coartem", signed_at: "2026-10-01T12:00:00Z" }, { id: "m2", encounter_id: "e1", status: "draft", drug_name: "Not signed" }],
  communications: [{ id: "c1", conversation_id: "k1", subject: "Dose", body: "Take with food", author_name: "Dr B", sent_at: "2026-10-05T10:00:00Z" }],
  amendments: [{ id: "x1", kind: "amendment", encounter_id: "e2", record_label: "Note", original: "old", corrected: "new", reason: "typing error", decided_by_name: "Dr B", at: "2026-11-05T10:00:00Z" }],
  conversations: [],
});
const view = (over = {}) => ({ day: "2026-12-26", setting: { ...DEFAULT_SETTING, confirmed_at: "2026-01-01" }, clinicNames: ["Family planning"], fresh: true, hideSensitive: false, ...over });

test("a copy never carries a result a doctor is still holding", () => {
  const copy = buildCopy({ relation: "self", scope: "full", birth_date: "2011-01-01" }, raw(), view());
  const text = JSON.stringify(copy);
  assert.ok(!text.includes("HELD-VALUE") && !text.includes("Serious test"));
  assert.equal(copy.waiting, 1);
  assert.ok(text.includes("First wording") && text.includes("Second wording") && text.includes("Secret visit"));
  assert.ok(!text.includes("Wrong one") && !text.includes("Not signed"));
});

test("a parent's copy leaves out a teenager's private services", () => {
  const text = JSON.stringify(buildCopy({ relation: "parent", scope: "full", birth_date: "2011-01-01" }, raw(), view()));
  for (const secret of ["Secret visit", "Family planning", "Take with food", "typing error"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes("Malaria"));
  const unconfirmed = buildCopy({ relation: "parent", scope: "full", birth_date: "2011-01-01" }, raw(), view({ setting: DEFAULT_SETTING }));
  assert.deepEqual([unconfirmed.visits, unconfirmed.results, unconfirmed.medicines], [[], [], []]);
});

test("the FHIR file links up and has no repeated ids", () => {
  const copy = buildCopy({ relation: "self", scope: "full", birth_date: "2011-01-01" }, raw(), view());
  const bundle = toFhir(copy, { facility: { name: "H" }, mark: "Patient copy, Ada", at: "2026-12-26T10:00:00Z" });
  assert.equal(bundle.resourceType, "Bundle");
  const ids = bundle.entry.map((e) => `${e.resource.resourceType}/${e.resource.id}`);
  assert.equal(new Set(ids).size, ids.length);
  const refs = [...JSON.stringify(bundle).matchAll(/"reference":"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 5 && refs.every((r) => ids.includes(r)));
  const old = bundle.entry.find((e) => e.resource.id === "n1").resource;
  assert.equal(old.status, "superseded");
  assert.ok(Buffer.from(old.content[0].attachment.data, "base64").toString().includes("First wording"));
  assert.equal(bundle.entry.find((e) => e.resource.id === "r1").resource.valueQuantity.value, 12.1);
});