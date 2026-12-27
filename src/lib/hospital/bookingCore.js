// Booking rules shared by reception and the patient portal. Pure functions, no
// database and no imports, so each rule can be tested on its own.

const LAGOS = "Africa/Lagos";
const OFFSET_MIN = 60; // Nigeria keeps one offset all year: UTC+1, no DST.
const MINUTE = 60_000;

// A held slot is taken too: it waits for a payment or for a waitlist answer.
export const BOOKED = ["held", "booked", "confirmed", "arrived"];
export const UPCOMING = ["held", "booked", "confirmed"];
export const LATE_CHECKIN_MINUTES = 60;

export const BOOKING_DEFAULT = {
  online: false,
  days_ahead: 30,
  notice_hours: 2,
  payment_rule: "none",
  deposit_kobo: 0,
  hold_minutes: 30,
  cancel_hours: 24,
  cancel_policy: "",
  offer_minutes: 15,
  checkin_minutes: 60,
  directions: "",
  entrance_token: "",
};

export const PREFERENCE_DEFAULT = { whatsapp: true, sms: true, email: true, reminders: true, marketing: false };

export const lagosDay = (iso = new Date().toISOString()) => new Date(iso).toLocaleDateString("en-CA", { timeZone: LAGOS });
export const lagosTime = (iso) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: LAGOS, hour: "2-digit", minute: "2-digit" });
export const lagosDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { timeZone: LAGOS, weekday: "short", day: "numeric", month: "short" });
export const whenText = (iso) => `${lagosDate(iso)}, ${lagosTime(iso)}`;

export const weekdayOf = (dateKey) => new Date(`${dateKey}T00:00:00Z`).getUTCDay();
export const addDays = (dateKey, days) => new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const dayBounds = (dateKey) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, d, 0, -OFFSET_MIN)).toISOString();
  const end = new Date(new Date(start).getTime() + 86_400_000).toISOString();
  return { start, end };
};

export function slotsFor(schedule, dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [sh, sm] = String(schedule.start_time || "09:00").split(":").map(Number);
  const [eh, em] = String(schedule.end_time || "13:00").split(":").map(Number);
  const step = Number(schedule.slot_minutes) || 20;
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  const out = [];
  for (let minute = start; minute + step <= end; minute += step) {
    out.push(new Date(Date.UTC(y, m - 1, d, 0, minute - OFFSET_MIN)).toISOString());
  }
  return out;
}

// hours: { department_id, shifts: [{ clinician_id, unit_id, start_at, end_at }],
//          leave: [{ clinician_id, start_date, end_date }] }
export const onLeave = (hours, clinicianId, dateKey) => hours.leave.some((l) => l.clinician_id === clinicianId && l.start_date <= dateKey && l.end_date >= dateKey);

// The roster comes first: a slot exists only inside a published shift in the
// clinic's department, and never during approved leave.
export function worksAt(hours, schedule, at) {
  if (onLeave(hours, schedule.clinician_id, lagosDay(at))) return false;
  const until = new Date(Date.parse(at) + (Number(schedule.slot_minutes) || 20) * MINUTE).toISOString();
  return hours.shifts.some(
    (s) => s.clinician_id === schedule.clinician_id && (!hours.department_id || s.unit_id === hours.department_id) && s.start_at <= at && s.end_at >= until,
  );
}

export const workingSlots = (hours, schedule, dateKey) => slotsFor(schedule, dateKey).filter((at) => worksAt(hours, schedule, at));

// A hold nobody used in time stops counting at once, before it is tidied away.
export const holdsSlot = (a, now) => BOOKED.includes(a.status) && !(a.status === "held" && Date.parse(a.hold_expires_at) <= now);

export function sessionRows(schedule, dateKey, appointments, now) {
  const slots = new Set(slotsFor(schedule, dateKey));
  return appointments.filter((a) => a.clinician_id === schedule.clinician_id && slots.has(a.scheduled_at) && holdsSlot(a, now));
}

// Every day with a released session, each with its free slots (none = full).
export function openDays({ schedules, appointments, from, days, now, noticeHours, works = () => true }) {
  const earliest = new Date(now + noticeHours * 60 * MINUTE).toISOString();
  const out = [];
  for (let i = 0; i <= days; i += 1) {
    const date = addDays(from, i);
    const today = schedules.filter((s) => s.weekday === weekdayOf(date));
    const slots = [];
    let sessions = 0;
    for (const s of today) {
      const all = slotsFor(s, date).filter((at) => at > earliest && works(s, at));
      if (!all.length) continue;
      sessions += 1;
      const rows = sessionRows(s, date, appointments, now);
      if (rows.length >= (Number(s.capacity) || Infinity)) continue;
      const taken = new Set(rows.map((a) => a.scheduled_at));
      for (const at of all) if (!taken.has(at)) slots.push({ at, clinician_id: s.clinician_id, clinician_name: s.clinician_name || "" });
    }
    if (sessions) out.push({ date, slots: slots.sort((a, b) => a.at.localeCompare(b.at)) });
  }
  return out;
}

// Two people can press Book together. Both rows are written, both read the
// session back, and this decides the same winner for both: the earlier row.
export function lostSlot(mine, rows, capacity, ignoreId = "") {
  const ahead = rows
    .filter((r) => r.id !== mine.id && r.id !== ignoreId)
    .filter((r) => r.created_date < mine.created_date || (r.created_date === mine.created_date && r.id < mine.id));
  if (ahead.some((r) => r.patient_id === mine.patient_id)) return "SAME_PATIENT";
  if (ahead.some((r) => r.scheduled_at === mine.scheduled_at)) return "TAKEN";
  return ahead.length >= (Number(capacity) || Infinity) ? "FULL" : "";
}

export function waitlistOrder(entries, slot) {
  return entries
    .filter((e) => e.status === "waiting" && e.clinic_id === slot.clinic_id && (!e.clinician_id || e.clinician_id === slot.clinician_id) && slot.scheduled_at < e.before)
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at));
}

export function checkinWindow(scheduledAt, opensMinutes) {
  const at = Date.parse(scheduledAt);
  return { from: new Date(at - opensMinutes * MINUTE).toISOString(), to: new Date(at + LATE_CHECKIN_MINUTES * MINUTE).toISOString() };
}

export const isLate = (scheduledAt, cancelHours, now) => Date.parse(scheduledAt) - now < cancelHours * 60 * MINUTE;

// Someone who booked inside the window has only just seen the time.
export function reminderDue(a, now) {
  const at = Date.parse(a.scheduled_at);
  const booked = Date.parse(a.booked_at) || 0;
  const due = (hours) => at - hours * 60 * MINUTE;
  if (now >= at || !["booked", "confirmed"].includes(a.status)) return "";
  if (now >= due(2)) return !a.reminded_hours && booked < due(2) ? "hours" : "";
  return now >= due(24) && !a.reminded_day && booked < due(24) ? "day" : "";
}

// Which way to alert someone, or null for "do not send this at all".
// `connected` holds the channels this app can really use today.
export function pickChannel(preference, category, connected) {
  const p = { ...PREFERENCE_DEFAULT, ...preference };
  if (category === "marketing" && p.marketing !== true) return null;
  if (category === "reminder" && !p.reminders) return null;
  return ["whatsapp", "sms", "email"].find((c) => p[c] && connected.has(c)) || "portal";
}
