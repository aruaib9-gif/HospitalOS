// Run with: node --test tests/flow.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTING,
  TEMPLATE_LIBRARY,
  deriveSteps,
  eligible,
  estimateAll,
  patientView,
  rankSteps,
  roundRange,
  waitRange,
} from "../src/lib/hospital/flowCore.js";

const at = (hhmm) => `2026-12-26T${hhmm}:00.000Z`;
const setting = { ...DEFAULT_SETTING, stats: {} };
const template = TEMPLATE_LIBRARY.find((t) => t.key === "new_opd").steps;

const journey = (id, extra = {}) => ({ id, status: "active", priority_level: 4, priority_flags: [], age_years: 30, arrived_at: at("08:00"), clinic_id: "c1", ticket_number: id, ...extra });
const ready = (id, journeyId, queued, extra = {}) => ({ id, journey_id: journeyId, key: "consult", service_type: "consultation", state: "ready", clinic_id: "c1", modality: "", ready_at: queued, queued_at: queued, sequence: 30, depends_on: [], ...extra });
const order = (rows, journeys, now, s = setting) => rankSteps(rows, Object.fromEntries(journeys.map((j) => [j.id, j])), s, now).map((r) => r.step.id);

// Applies derived changes the way the server writes them.
function apply(existing, args) {
  const steps = existing.map((s) => ({ ...s }));
  for (const change of deriveSteps({ template, setting, now: at("10:00"), ...args, existing })) {
    if (change.create) steps.push({ id: change.key, journey_id: args.journey.id, key: change.key, ...change.create });
    else Object.assign(steps.find((s) => s.id === change.id), change.patch);
  }
  return steps;
}
const stateOf = (steps) => Object.fromEntries(steps.map((s) => [s.key, s.state]));

test("a red patient behind eight green patients is first", () => {
  const journeys = Array.from({ length: 8 }, (_, i) => journey(`g${i}`));
  journeys.push(journey("red", { priority_level: 1 }));
  const rows = journeys.map((j, i) => ready(j.id, j.id, i === 8 ? at("09:55") : at("09:00")));
  assert.equal(order(rows, journeys, at("10:00"))[0], "red");
});

test("a punctual 09:30 booking goes before an 08:50 walk-in, and the setting switches it off", () => {
  const booked = journey("booked", { appointment_at: at("09:30"), arrived_at: at("09:20") });
  const walkIn = journey("walkin", { arrived_at: at("08:50") });
  const rows = [ready("walkin", "walkin", at("08:50")), ready("booked", "booked", at("09:20"))];
  assert.deepEqual(order(rows, [booked, walkIn], at("09:30")), ["booked", "walkin"]);
  assert.deepEqual(order(rows, [booked, walkIn], at("09:30"), { ...setting, appointment_priority: false }), ["walkin", "booked"]);
});

test("30 minutes over target moves a green patient to the top of green, never above yellow", () => {
  const late = journey("late");
  const favoured = journey("favoured", { priority_flags: ["pregnant", "disability"], appointment_at: at("09:30"), early_warning_score: 9 });
  const yellow = journey("yellow", { priority_level: 3 });
  const rows = [ready("favoured", "favoured", at("09:25")), ready("late", "late", at("08:00")), ready("yellow", "yellow", at("09:29"))];
  assert.deepEqual(order(rows, [late, favoured, yellow], at("09:30")), ["yellow", "late", "favoured"]);
});

test("tests ordered: payment, then sample and X-ray in parallel, then review", () => {
  const j = journey("j");
  const ticket = { status: "in_consultation" };
  let steps = apply([], { journey: j, facts: { ticket } });
  const lab = { id: "l", status: "ordered", invoice_id: "i", tat_hours: 1, ordered_at: at("09:50") };
  const xray = { id: "x", status: "requested", modality: "xray", invoice_id: "i", tat_hours: 1, requested_at: at("09:50") };
  const open = { id: "i", status: "open", balance_kobo: 100 };
  const facts = { ticket: { status: "done" }, labs: [lab], imaging: [xray], invoices: [open] };
  steps = apply(steps, { journey: j, facts });
  assert.deepEqual(stateOf(steps), { registration: "completed", triage: "completed", consult: "completed", payment: "ready", sample_collection: "blocked", imaging_xray: "blocked", review: "blocked" });
  assert.equal(steps.find((s) => s.key === "sample_collection").blocked_reason, "Waiting for payment");

  // Paid: both open at once.
  const paid = [{ ...open, status: "paid", balance_kobo: 0 }];
  steps = apply(steps, { journey: j, facts: { ...facts, invoices: paid } });
  assert.equal(stateOf(steps).payment, "completed");
  assert.equal(stateOf(steps).sample_collection, "ready");
  assert.equal(stateOf(steps).imaging_xray, "ready");

  // Collected and taken but not released: review waits. Released: review is ready.
  const taken = { ...facts, invoices: paid, labs: [{ ...lab, status: "collected", collected_at: at("09:55") }], imaging: [{ ...xray, status: "acquired" }] };
  steps = apply(steps, { journey: j, facts: taken });
  assert.equal(stateOf(steps).review, "blocked");
  assert.match(steps.find((s) => s.key === "review").blocked_reason, /^Waiting for test results/);
  steps = apply(steps, { journey: j, facts: { ...taken, labs: [{ ...lab, status: "released" }], imaging: [{ ...xray, status: "released" }] } });
  assert.equal(stateOf(steps).review, "ready");
});

test("a red patient is never held for payment", () => {
  const facts = { ticket: { status: "done" }, labs: [{ id: "l", status: "ordered", invoice_id: "i", ordered_at: at("09:50") }], invoices: [{ id: "i", status: "open", balance_kobo: 5 }] };
  const steps = apply([], { journey: journey("j", { priority_level: 1 }), facts });
  assert.equal(stateOf(steps).sample_collection, "ready");
});

test("tests ordered at the review start a second round", () => {
  const j = journey("j");
  const lab = { id: "l", status: "released", ordered_at: at("09:00") };
  let steps = apply([], { journey: j, facts: { ticket: { status: "done" }, labs: [lab] } });
  Object.assign(steps.find((s) => s.key === "review"), { state: "completed", completed_at: at("10:30") });
  const again = { id: "m", status: "ordered", ordered_at: at("10:31") };
  steps = apply(steps, { journey: j, facts: { ticket: { status: "done" }, labs: [lab, again] }, now: at("10:32") });
  assert.equal(stateOf(steps)["sample_collection-2"], "ready");
  assert.equal(stateOf(steps)["review-2"], "blocked");
});

test("an HMO decision, not payment, holds imaging that needs approval", () => {
  const facts = { ticket: { status: "done" }, imaging: [{ id: "x", modality: "ct", status: "awaiting_preauth", requested_at: at("09:50") }] };
  const steps = apply([], { journey: journey("j"), facts });
  assert.equal(steps.find((s) => s.key === "imaging_ct").blocked_reason, "Waiting for HMO approval");
});

test("every template derives without a step stuck behind a missing one", () => {
  for (const t of TEMPLATE_LIBRARY) {
    const ticket = t.needs_clinic ? { status: "waiting_triage" } : null;
    let steps = [];
    for (let i = 0; i < 10; i += 1) {
      steps = apply(steps, { journey: journey("j"), template: t.steps, facts: { ticket } });
      const next = steps.filter((s) => s.state === "ready");
      if (!next.length) break;
      for (const s of next) {
        s.state = "completed";
        if (s.key === "triage" && ticket) ticket.status = "waiting_doctor";
        if (s.key === "consult" && ticket) ticket.status = "done";
      }
    }
    assert.ok(steps.every((s) => s.state === "completed"), `${t.key}: ${JSON.stringify(stateOf(steps))}`);
  }
});

test("a review goes back to its own doctor while that doctor is working", () => {
  const own = { id: "p1", status: "busy", service_types: ["review"], current_staff_id: "dr1" };
  const other = { id: "p2", status: "open", service_types: ["review"], current_staff_id: "dr2" };
  const review = { service_type: "review", preferred_staff_id: "dr1", assigned_point_id: "" };
  assert.equal(eligible(other, review, [own, other]), false);
  assert.equal(eligible(own, review, [own, other]), true);
  assert.equal(eligible(other, review, [{ ...own, status: "closed" }, other]), true);
});

test("worked example: 4 ahead, 2 busy rooms, 15/25 min gives about 40-90 min", () => {
  assert.deepEqual(roundRange(waitRange({ ahead: 4, busy: 2, rooms: 2, median: 15, p80: 25, level: 4, walking: 3 })), [40, 90]);
});

test("pausing a room lengthens the estimate, and no open room gives none", () => {
  const journeys = [journey("a"), journey("b"), journey("c")];
  const steps = journeys.map((j, i) => ready(j.id, j.id, at(`09:0${i}`)));
  const room = (id, status) => ({ id, status, is_active: true, service_types: ["consultation"] });
  const est = (points) => estimateAll({ steps, journeys, points, setting, now: at("09:10") });
  const two = est([room("1", "busy"), room("2", "busy")]).stepOut.c.range[1];
  const one = est([room("1", "busy"), room("2", "paused")]).stepOut.c.range[1];
  assert.ok(one > two);
  assert.equal(est([room("1", "closed")]).journeyOut.a, null);
});

test("the patient view hides sensitive clinics and never carries urgency", () => {
  const j = journey("j", { priority_level: 2, est_low: 10, est_high: 25 });
  const view = patientView({ journey: j, steps: [ready("s", "j", at("09:00"))], points: [], setting: { ...setting, sensitive_clinic_ids: ["c1"] } });
  assert.equal(view.steps[0].label, "Specialist consultation");
  assert.equal(view.left, "about 10–25 min");
  assert.ok(!JSON.stringify(view).includes("priority"));
});