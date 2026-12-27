import "server-only";
// Slots, holds and the waitlist. A slot is always taken by writing a row first
// and then checking who was first (see lostSlot), so two phones cannot share it.
import { asList } from "@/server/hospital/access";
import { doctorHours } from "@/server/hospital/availability";
import { BOOKED, BOOKING_DEFAULT, UPCOMING, dayBounds, addDays, lagosDay, lostSlot, openDays, sessionRows, slotsFor, waitlistOrder, weekdayOf, whenText, worksAt } from "@/lib/hospital/bookingCore";
import { cached, forget } from "@/server/hospital/cache";
import { heldOnAccount } from "@/server/hospital/checkin";
import { sendToPatient } from "@/server/portal/message";
import { changed, nowIso } from "@/server/portal/portal";

const later = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

export async function bookingSetting(db, tenantId) {
  const row = await cached(`booking-setting:${tenantId}`, 30, async () => asList(await db.BookingSetting.filter({ tenant_id: tenantId }, { sort: "created_date", limit: 1 }))[0] || {});
  return { ...BOOKING_DEFAULT, ...row };
}

export const onlineSessions = (db, tenantId) =>
  cached(`online-sessions:${tenantId}`, 30, async () =>
    asList(await db.DoctorSchedule.filter({ tenant_id: tenantId, status: "active", online: true }, { sort: "start_time", limit: 300 })),
  );

const hoursFor = async (db, { tenantId, clinicId, sessions, from, to }) =>
  doctorHours(db, { tenantId, clinic: await db.Clinic.get(clinicId), clinicianIds: sessions.map((s) => s.clinician_id), from, to });

export async function clinicDays(db, { tenantId, clinicId, clinicianId = "", setting }) {
  const from = lagosDay();
  const sessions = (await onlineSessions(db, tenantId)).filter((s) => s.clinic_id === clinicId);
  const [hours, appointments] = await Promise.all([
    cached(`clinic-hours:${clinicId}`, 30, () => hoursFor(db, { tenantId, clinicId, sessions, from, to: addDays(from, setting.days_ahead) })),
    cached(`clinic-slots:${clinicId}`, 5, async () =>
      asList(
        await db.Appointment.filter(
          { tenant_id: tenantId, clinic_id: clinicId, status: { $in: BOOKED }, scheduled_at: { $gte: nowIso(), $lt: dayBounds(addDays(from, setting.days_ahead)).end } },
          { sort: "scheduled_at", limit: 3000 },
        ),
      ),
    ),
  ]);
  const schedules = sessions.filter((s) => !clinicianId || s.clinician_id === clinicianId);
  return openDays({ schedules, appointments, from, days: setting.days_ahead, now: Date.now(), noticeHours: setting.notice_hours, works: (s, at) => worksAt(hours, s, at) });
}

// The session a slot belongs to, if the doctor is rostered then. Read live:
// leave approved a moment ago must already close the slot.
export async function sessionFor(db, slot) {
  const day = lagosDay(slot.scheduled_at);
  const session = (await onlineSessions(db, slot.tenant_id)).find(
    (s) => s.clinic_id === slot.clinic_id && s.clinician_id === slot.clinician_id && s.weekday === weekdayOf(day) && slotsFor(s, day).includes(slot.scheduled_at),
  );
  if (!session) return undefined;
  const hours = await hoursFor(db, { tenantId: slot.tenant_id, clinicId: slot.clinic_id, sessions: [session], from: day, to: day });
  return worksAt(hours, session, slot.scheduled_at) ? session : undefined;
}

// Returns { appointment } or { lost: "TAKEN" | "FULL" | "SAME_PATIENT" }.
export async function claimSlot(db, session, fields) {
  const day = lagosDay(fields.scheduled_at);
  const mine = await db.Appointment.create({
    slot_minutes: Number(session.slot_minutes) || 20,
    clinician_name: session.clinician_name || "",
    branch_id: session.branch_id || "",
    source: "portal",
    booked_at: nowIso(),
    ...fields,
  });
  const rows = asList(
    await db.Appointment.filter(
      { tenant_id: fields.tenant_id, clinic_id: fields.clinic_id, clinician_id: fields.clinician_id, scheduled_at: { $in: slotsFor(session, day) }, status: { $in: BOOKED } },
      { limit: 300 },
    ),
  );
  // Compared as stored, so both sides of a race see the same times.
  const stored = rows.find((r) => r.id === mine.id) || mine;
  const lost = lostSlot(stored, sessionRows(session, day, rows, Date.now()), session.capacity, fields.replaces_id);
  forget(`clinic-slots:${fields.clinic_id}`);
  if (!lost) return { appointment: mine };
  await db.Appointment.delete(mine.id);
  return { lost };
}

// ---------------------------------------------------------------------------
// Payment at booking
// ---------------------------------------------------------------------------

const COVERED = ["hmo", "nhia", "corporate"];

export const needsDeposit = (setting, patient) => setting.payment_rule === "deposit" && setting.deposit_kobo > 0 && !COVERED.includes(patient.payer_type);

export const missingCover = (setting, patient) =>
  setting.payment_rule === "hmo_check" && ["hmo", "nhia"].includes(patient.payer_type) && !(patient.hmo_name && patient.hmo_member_number);

// Money already on the account counts once per booking that relies on it.
export async function depositCovered(db, appointment) {
  const [balance, others] = await Promise.all([
    heldOnAccount(db, appointment.tenant_id, appointment.patient_id),
    db.Appointment.filter({ tenant_id: appointment.tenant_id, patient_id: appointment.patient_id, status: { $in: ["booked", "confirmed"] }, deposit_kobo: { $gt: 0 } }, { limit: 50 }),
  ]);
  const promised = asList(others).filter((a) => a.id !== appointment.id && a.id !== appointment.replaces_id).reduce((sum, a) => sum + a.deposit_kobo, 0);
  return balance - promised >= appointment.deposit_kobo;
}

// ---------------------------------------------------------------------------
// Turning a hold into a booking, or letting it go
// ---------------------------------------------------------------------------

export async function confirmHold(db, appointment) {
  const won = await db.Appointment.updateMany(
    { id: appointment.id, status: "held", hold_expires_at: { $gt: nowIso() } },
    { $set: { status: "booked", hold_kind: "", hold_expires_at: "", booked_at: nowIso() } },
  );
  if (!changed(won)) return false;
  if (appointment.replaces_id) await cancelReplaced(db, appointment);
  return true;
}

// The visit this one takes over from is given up, and its slot offered on.
export async function cancelReplaced(db, appointment) {
  const old = await db.Appointment.get(appointment.replaces_id);
  const done = await db.Appointment.updateMany(
    { id: old.id, patient_id: appointment.patient_id, status: { $in: UPCOMING } },
    { $set: { status: "cancelled", cancelled_reason: `Moved to ${whenText(appointment.scheduled_at)}` } },
  );
  if (changed(done)) await releaseSlot(db, old);
}

export async function endHold(db, appointment, reason) {
  const done = await db.Appointment.updateMany({ id: appointment.id, status: "held" }, { $set: { status: "cancelled", cancelled_reason: reason } });
  if (!changed(done)) return;
  await releaseSlot(db, appointment);
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------

// A slot has come free: the first person waiting for it gets it on hold.
export async function releaseSlot(db, slot) {
  forget(`clinic-slots:${slot.clinic_id}`);
  if (slot.scheduled_at <= later(60)) return;
  const setting = await bookingSetting(db, slot.tenant_id);
  if (!setting.online) return;
  const session = await sessionFor(db, slot);
  if (!session) return;
  const entries = asList(await db.WaitlistEntry.filter({ tenant_id: slot.tenant_id, clinic_id: slot.clinic_id, status: "waiting" }, { sort: "joined_at", limit: 200 }));

  for (const entry of waitlistOrder(entries, slot)) {
    const mine = await db.WaitlistEntry.updateMany({ id: entry.id, status: "waiting" }, { $set: { status: "offered" } });
    if (!changed(mine)) continue;
    const { appointment, lost } = await claimSlot(db, session, {
      tenant_id: slot.tenant_id,
      clinic_id: slot.clinic_id,
      clinic_name: entry.clinic_name,
      clinician_id: slot.clinician_id,
      patient_id: entry.patient_id,
      scheduled_at: slot.scheduled_at,
      status: "held",
      hold_kind: "offer",
      hold_expires_at: later(setting.offer_minutes),
      waitlist_id: entry.id,
      replaces_id: entry.replaces_id || "",
      booked_by_id: entry.joined_by_user_id,
      booked_by_name: "Waitlist",
    });
    if (appointment) {
      await db.WaitlistEntry.update(entry.id, { offer_appointment_id: appointment.id });
      await sendToPatient(db, appointment, { category: "service", kind: "waitlist_offer", text: `An earlier appointment is free on ${whenText(slot.scheduled_at)}. We hold it for you for ${setting.offer_minutes} minutes. Open Appointments to take it.` });
      return;
    }
    await db.WaitlistEntry.update(entry.id, { status: "waiting" });
    if (lost !== "SAME_PATIENT") return;
  }
}
