// node --test tests/booking.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkinWindow, isLate, lagosTime, lostSlot, openDays, pickChannel, reminderDue, waitlistOrder, workingSlots, worksAt } from "../src/lib/hospital/bookingCore.js";
import { clinicHidden, managesProfile } from "../src/lib/portal/portalCore.js";

const NOW = Date.parse("2027-01-04T06:00:00Z"); // Monday 07:00 in Lagos
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();
const session = { clinician_id: "d1", clinician_name: "Dr A", weekday: 1, start_time: "09:00", end_time: "10:00", slot_minutes: 20, capacity: 3 };
const at = (time, day = "2027-01-04") => iso(Date.parse(`${day}T${time}:00+01:00`));
const row = (id, time, extra = {}) => ({ id, clinician_id: "d1", patient_id: id, scheduled_at: at(time), status: "booked", created_date: id, ...extra });
const days = (appointments, extra = {}) => openDays({ schedules: [session], appointments, from: "2027-01-04", days: 7, now: NOW, noticeHours: 0, ...extra });

test("a full day shows no slots and the next free one is a week later", () => {
  const found = days([row("a", "09:00"), row("b", "09:20"), row("c", "09:40")]);
  assert.deepEqual(found.map((d) => [d.date, d.slots.length]), [["2027-01-04", 0], ["2027-01-11", 3]]);
  assert.equal(found.find((d) => d.slots.length).slots[0].at, at("09:00", "2027-01-11"));
});

test("a hold keeps the slot until it runs out", () => {
  const held = (until) => row("h", "09:00", { status: "held", hold_expires_at: iso(until) });
  assert.equal(days([held(NOW + HOUR)])[0].slots.length, 2);
  assert.equal(days([held(NOW - 1)])[0].slots.length, 3);
});

const hours = (extra = {}) => ({ department_id: "opd", shifts: [{ clinician_id: "d1", unit_id: "opd", start_at: at("08:00"), end_at: at("09:40") }], leave: [], ...extra });

test("only slots inside a published shift in the clinic's department are open", () => {
  assert.deepEqual(workingSlots(hours(), session, "2027-01-04"), [at("09:00"), at("09:20")]); // 09:40 would end after the shift
  assert.deepEqual(workingSlots(hours(), session, "2027-01-11"), []); // no roster for that week
  assert.deepEqual(workingSlots(hours({ department_id: "lab" }), session, "2027-01-04"), []);
  assert.deepEqual(workingSlots(hours(), { ...session, clinician_id: "d2" }, "2027-01-04"), []);
});

test("approved leave closes the day even when the shift is still on the roster", () => {
  const away = hours({ leave: [{ clinician_id: "d1", start_date: "2027-01-04", end_date: "2027-01-05" }] });
  assert.deepEqual(workingSlots(away, session, "2027-01-04"), []);
  assert.deepEqual(days([], { works: (s, slot) => worksAt(away, s, slot) }), []);
  assert.deepEqual(days([], { works: (s, slot) => worksAt(hours(), s, slot) }).map((d) => [d.date, d.slots.length]), [["2027-01-04", 2]]);
});

test("capacity and notice both limit what is offered", () => {
  assert.equal(openDays({ schedules: [{ ...session, capacity: 1 }], appointments: [row("a", "09:00")], from: "2027-01-04", days: 0, now: NOW, noticeHours: 0 })[0].slots.length, 0);
  assert.equal(days([], { noticeHours: 24 })[0].date, "2027-01-11");
});

test("two people pressing Book together: only the first keeps it", () => {
  const rows = [row("1", "09:00"), row("2", "09:00")];
  assert.equal(lostSlot(rows[0], rows, 3), "");
  assert.equal(lostSlot(rows[1], rows, 3), "TAKEN");
  assert.equal(lostSlot(row("3", "09:40"), [row("1", "09:00"), row("2", "09:20")], 2), "FULL");
  assert.equal(lostSlot(row("3", "09:40", { patient_id: "1" }), [row("1", "09:00")], 9), "SAME_PATIENT");
  assert.equal(lostSlot(row("3", "09:40", { patient_id: "1" }), [row("1", "09:00")], 9, "1"), "");
});

test("the waitlist is served in order of joining, and only for earlier slots", () => {
  const entry = (id, joined, extra) => ({ id, status: "waiting", clinic_id: "c", clinician_id: "", before: at("12:00"), joined_at: joined, ...extra });
  const slot = { clinic_id: "c", clinician_id: "d1", scheduled_at: at("09:00") };
  const order = waitlistOrder([entry("late", "3"), entry("first", "1"), entry("otherDoctor", "0", { clinician_id: "d2" }), entry("sooner", "0", { before: at("08:00") }), entry("gone", "0", { status: "left" })], slot);
  assert.deepEqual(order.map((e) => e.id), ["first", "late"]);
});

test("check-in opens 60 minutes before", () => {
  const w = checkinWindow(at("10:00"), 60);
  assert.equal(`${lagosTime(w.from)} ${lagosTime(w.to)}`, "09:00 11:00");
  assert.equal(at("07:00") < w.from, true);
});

test("late changes", () => {
  assert.equal(isLate(at("09:00"), 24, NOW), true);
  assert.equal(isLate(at("09:00", "2027-01-06"), 24, NOW), false);
});

test("reminders go once at 24 hours and once at 2", () => {
  const a = { status: "booked", scheduled_at: iso(NOW + 23 * HOUR), booked_at: iso(NOW - 48 * HOUR) };
  assert.equal(reminderDue(a, NOW), "day");
  assert.equal(reminderDue({ ...a, reminded_day: true }, NOW), "");
  assert.equal(reminderDue(a, NOW + 22 * HOUR), "hours");
  assert.equal(reminderDue(a, NOW + 23 * HOUR), "");
  assert.equal(reminderDue({ ...a, booked_at: iso(NOW - HOUR / 2) }, NOW), "");
  assert.equal(reminderDue({ ...a, status: "cancelled" }, NOW), "");
});

test("a channel the patient turned off is never used", () => {
  const all = new Set(["whatsapp", "sms", "email"]);
  assert.equal(pickChannel({}, "reminder", all), "whatsapp");
  assert.equal(pickChannel({ whatsapp: false }, "reminder", all), "sms");
  assert.equal(pickChannel({ whatsapp: false, sms: false }, "reminder", all), "email");
  assert.equal(pickChannel({ whatsapp: false, sms: false, email: false }, "service", all), "portal");
  assert.equal(pickChannel({}, "service", new Set(["email"])), "email");
  assert.equal(pickChannel({ reminders: false }, "reminder", all), null);
});

test("marketing is never sent unless switched on", () => {
  assert.equal(pickChannel({}, "marketing", new Set(["email"])), null);
  assert.equal(pickChannel({ marketing: true }, "marketing", new Set(["email"])), "email");
});

test("a parent does not learn of a teenager's confidential clinic", () => {
  const setting = { confidential_age: 13, confidential_clinic_ids: ["sh"], confirmed_at: "x" };
  assert.equal(clinicHidden("parent", "2012-06-01", "sh", "2027-01-04", setting), true);
  assert.equal(clinicHidden("parent", "2012-06-01", "gp", "2027-01-04", setting), false);
  assert.equal(clinicHidden("parent", "2012-06-01", "gp", "2027-01-04", { ...setting, confirmed_at: "" }), true);
  assert.equal(clinicHidden("self", "2012-06-01", "sh", "2027-01-04", setting), false);
});

test("who may change contact details", () => {
  assert.equal(managesProfile({ relation: "self", scope: "full" }), true);
  assert.equal(managesProfile({ relation: "parent", scope: "full" }), true);
  assert.equal(managesProfile({ relation: "parent", scope: "appointments_bills" }), false);
  assert.equal(managesProfile({ relation: "caregiver", scope: "full" }), false);
});