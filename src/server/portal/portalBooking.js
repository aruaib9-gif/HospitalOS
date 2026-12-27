import "server-only";
// Appointments in the patient portal: see, book, move, cancel, wait for earlier.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { UPCOMING, addDays, checkinWindow, dayBounds, isLate, lagosDay, whenText } from "@/lib/hospital/bookingCore";
import { cached } from "@/server/hospital/cache";
import { paymentChoices } from "@/server/hospital/gateway";
import { bookingSetting, cancelReplaced, claimSlot, clinicDays, confirmHold, depositCovered, endHold, missingCover, needsDeposit, onlineSessions, releaseSlot, sessionFor } from "@/server/portal/booking";
import { sendToPatient } from "@/server/portal/message";
import { clinicHidden } from "@/lib/portal/portalCore";
import { auditPortal, changed, loadPortal, nowIso, portalSetting, requirePerson, today } from "@/server/portal/portal";

const id = z.string().min(1).max(60);
const MAX_UPCOMING = 5;
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified) refuse("Reception checks your ID on your first visit. After that you can book here.");
  const [setting, rules] = await Promise.all([portalSetting(portal.db, person.tenant_id), bookingSetting(portal.db, person.tenant_id)]);
  const hidden = (clinicId) => clinicHidden(person.relation, person.birth_date, clinicId, today(), setting);
  return { portal, db: portal.db, person, rules, hidden };
}

const branchesOf = (db, tenantId) =>
  cached(`portal-branches:${tenantId}`, 300, async () => asList(await db.Branch.filter({ tenant_id: tenantId, status: "active" }, { limit: 50 })));

async function ownAppointment({ db, person, hidden }, appointmentId) {
  const row = asList(await db.Appointment.filter({ id: appointmentId, tenant_id: person.tenant_id, patient_id: person.id }, { limit: 1 }))[0];
  if (!row || hidden(row.clinic_id)) throw notFound("Appointment");
  return row;
}

export const getAppointments = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, rules, hidden } = await open(context, data.patientId);
    const own = { tenant_id: person.tenant_id, patient_id: person.id };
    const [rows, waits, followUps, branches] = await Promise.all([
      db.Appointment.filter(own, { sort: "-scheduled_at", limit: 60 }),
      db.WaitlistEntry.filter({ ...own, status: "waiting" }, { limit: 20 }),
      db.FollowUp.filter({ ...own, status: "pending", due_date: { $gte: addDays(today(), -14) } }, { sort: "due_date", limit: 5 }),
      branchesOf(db, person.tenant_id),
    ]);
    const now = Date.now();
    const primary = branches.find((b) => b.is_primary) || branches[0];
    const shown = asList(rows).filter((a) => !hidden(a.clinic_id));
    const shape = (a) => {
      const branch = branches.find((b) => b.id === a.branch_id) || primary;
      return {
        id: a.id,
        clinic: a.clinic_name || "Clinic",
        with: a.clinician_name || "",
        at: a.scheduled_at,
        minutes: a.slot_minutes || 20,
        status: a.status,
        branch: branch?.name || "",
        address: [branch?.address, branch?.state].filter(Boolean).join(", "),
        phone: branch?.phone || "",
        clinic_id: a.clinic_id,
        clinician_id: a.clinician_id || "",
        late: isLate(a.scheduled_at, rules.cancel_hours, now),
        hold: a.status === "held" ? { kind: a.hold_kind, until: a.hold_expires_at, deposit_kobo: a.deposit_kobo || 0 } : null,
        checkin: checkinWindow(a.scheduled_at, rules.checkin_minutes),
      };
    };
    const isNext = (a) => UPCOMING.includes(a.status) && Date.parse(a.scheduled_at) > now - 3_600_000 && !(a.status === "held" && Date.parse(a.hold_expires_at) <= now);
    await auditPortal(portal, person, { action: "read", detail: "Opened appointments" });
    return {
      online: rules.online,
      pay_online: (await paymentChoices(db, person.tenant_id)).providers.length > 0,
      cancel_hours: rules.cancel_hours,
      cancel_policy: rules.cancel_policy,
      directions: rules.directions,
      upcoming: shown.filter(isNext).map(shape).reverse(),
      past: shown.filter((a) => !isNext(a) && a.status !== "held").slice(0, 20).map(shape),
      waiting: asList(waits).filter((w) => !hidden(w.clinic_id)).map((w) => ({ id: w.id, clinic: w.clinic_name, with: w.clinician_name, before: w.before })),
      // A follow-up note does not say which clinic, so a parent of a teenager does not see it.
      follow_ups: hidden("") ? [] : asList(followUps).map((f) => ({ id: f.id, due: f.due_date.slice(0, 10), with: f.clinician_name || "" })),
    };
  });

export const getBookingChoices = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { db, person, rules, hidden } = await open(context, data.patientId);
    if (!rules.online) return { online: false, clinics: [] };
    const [sessions, clinics, branches, patient] = await Promise.all([
      onlineSessions(db, person.tenant_id),
      db.Clinic.filter({ tenant_id: person.tenant_id, status: "active" }, { sort: "name", limit: 100 }),
      branchesOf(db, person.tenant_id),
      db.Patient.get(person.id),
    ]);
    return {
      online: true,
      missing_cover: missingCover(rules, patient),
      deposit_kobo: needsDeposit(rules, patient) ? rules.deposit_kobo : 0,
      hold_minutes: rules.hold_minutes,
      cancel_hours: rules.cancel_hours,
      cancel_policy: rules.cancel_policy,
      clinics: asList(clinics)
        .filter((c) => !hidden(c.id) && sessions.some((s) => s.clinic_id === c.id))
        .map((c) => {
          const mine = sessions.filter((s) => s.clinic_id === c.id);
          const places = [...new Set(mine.map((s) => branches.find((b) => b.id === s.branch_id)?.name).filter(Boolean))];
          return { id: c.id, name: c.name, branch: branches.length > 1 ? places.join(", ") : "", doctors: [...new Map(mine.map((s) => [s.clinician_id, { id: s.clinician_id, name: s.clinician_name || "Doctor" }])).values()] };
        }),
    };
  });

export const getFreeSlots = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, clinicId: id, clinicianId: z.string().max(60).optional() }))
  .handler(async ({ data, context }) => {
    const { db, person, rules, hidden } = await open(context, data.patientId);
    if (!rules.online || hidden(data.clinicId)) return { days: [], next: null };
    const days = await clinicDays(db, { tenantId: person.tenant_id, clinicId: data.clinicId, clinicianId: data.clinicianId, setting: rules });
    return { days, next: days.find((d) => d.slots.length)?.slots[0] || null };
  });

const LOST = {
  TAKEN: "Someone just took that time. Please choose another.",
  FULL: "That session is now full. Please choose another day.",
  SAME_PATIENT: "There is already a booking with this doctor on that day.",
};

export const bookOnline = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, clinicId: id, clinicianId: id, at: z.string().datetime(), reason: z.string().trim().max(200).optional(), replacesId: id.optional() }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person, rules, hidden } = opened;
    if (!rules.online || hidden(data.clinicId)) refuse("This clinic does not take online bookings. Please call the hospital.");
    const slot = { tenant_id: person.tenant_id, clinic_id: data.clinicId, clinician_id: data.clinicianId, scheduled_at: data.at };
    const session = await sessionFor(db, slot);
    const last = dayBounds(addDays(lagosDay(), rules.days_ahead)).end;
    if (!session || data.at >= last || isLate(data.at, rules.notice_hours, Date.now())) refuse("That time is not open for online booking.");

    let old = null;
    if (data.replacesId) {
      old = await ownAppointment(opened, data.replacesId);
      if (!["booked", "confirmed"].includes(old.status)) refuse("That appointment can no longer be moved.");
      if (isLate(old.scheduled_at, rules.cancel_hours, Date.now())) refuse(`It is less than ${rules.cancel_hours} hours to this appointment. Please call the hospital to move it.`);
    } else if ((await db.Appointment.count({ tenant_id: person.tenant_id, patient_id: person.id, status: { $in: UPCOMING }, scheduled_at: { $gt: nowIso() } })) >= MAX_UPCOMING) {
      refuse(`You can have ${MAX_UPCOMING} appointments at a time. Cancel one first, or call the hospital.`);
    }

    const [patient, clinic] = await Promise.all([db.Patient.get(person.id), db.Clinic.get(data.clinicId)]);
    if (missingCover(rules, patient)) refuse("We do not have your HMO name and member number. Please bring your card to reception, or call us, and then book.");
    const deposit = !old && needsDeposit(rules, patient) ? rules.deposit_kobo : old?.deposit_kobo || 0;
    const wanted = { ...slot, patient_id: person.id, deposit_kobo: deposit, replaces_id: old?.id || "" };
    const hold = deposit > 0 && !(await depositCovered(db, wanted));

    const { appointment, lost } = await claimSlot(db, session, {
      ...wanted,
      clinic_name: clinic.name,
      status: hold ? "held" : "booked",
      hold_kind: hold ? "payment" : "",
      hold_expires_at: hold ? new Date(Date.now() + rules.hold_minutes * 60_000).toISOString() : "",
      reason: data.reason || old?.reason || "",
      booked_by_id: portal.user.id,
      booked_by_name: person.relation === "self" ? person.name : `${portal.account.display_name} for ${person.name}`,
    });
    if (lost) {
      const days = await clinicDays(db, { tenantId: person.tenant_id, clinicId: data.clinicId, clinicianId: data.clinicianId, setting: rules });
      return { ok: false, message: LOST[lost], next: days.find((d) => d.slots.length)?.slots[0] || null };
    }
    if (old && !hold) await cancelReplaced(db, appointment);
    await auditPortal(portal, person, { action: old ? "update" : "create", resourceType: "Appointment", resourceId: appointment.id, detail: `${old ? "Moved to" : hold ? "Held" : "Booked"} ${clinic.name}, ${whenText(data.at)}` });
    await sendToPatient(db, appointment, {
      category: "service",
      kind: hold ? "appointment_held" : "appointment_booked",
      text: hold ? `Your appointment on ${whenText(data.at)} is held for ${rules.hold_minutes} minutes. It is confirmed when the hospital receives your deposit.` : `Your appointment is booked for ${whenText(data.at)}.`,
    });
    return { ok: true, held: hold, id: appointment.id };
  });

export const answerOffer = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, appointmentId: id, accept: z.boolean() }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person, rules } = opened;
    const offer = await ownAppointment(opened, data.appointmentId);
    if (offer.status !== "held" || offer.hold_kind !== "offer" || offer.hold_expires_at <= nowIso()) refuse("This offer has ended. You can join the waitlist again.");

    if (!data.accept) {
      await db.WaitlistEntry.update(offer.waitlist_id, { status: "declined" });
      await endHold(db, offer, "Offer declined");
      await auditPortal(portal, person, { action: "update", resourceType: "Appointment", resourceId: offer.id, detail: "Declined a waitlist offer" });
      return { ok: true };
    }
    const patient = await db.Patient.get(person.id);
    const wanted = { ...offer, deposit_kobo: needsDeposit(rules, patient) ? rules.deposit_kobo : 0 };
    if (wanted.deposit_kobo && !(await depositCovered(db, wanted))) {
      await db.Appointment.update(offer.id, { deposit_kobo: wanted.deposit_kobo, hold_kind: "payment", hold_expires_at: new Date(Date.now() + rules.hold_minutes * 60_000).toISOString() });
    } else {
      if (wanted.deposit_kobo) await db.Appointment.update(offer.id, { deposit_kobo: wanted.deposit_kobo });
      if (!(await confirmHold(db, offer))) refuse("This offer has ended. You can join the waitlist again.");
    }
    await db.WaitlistEntry.update(offer.waitlist_id, { status: "booked" });
    await auditPortal(portal, person, { action: "update", resourceType: "Appointment", resourceId: offer.id, detail: `Took a waitlist offer, ${whenText(offer.scheduled_at)}` });
    return { ok: true };
  });

export const cancelOnline = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, appointmentId: id, acceptPolicy: z.boolean() }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person, rules } = opened;
    const row = await ownAppointment(opened, data.appointmentId);
    const late = row.status !== "held" && isLate(row.scheduled_at, rules.cancel_hours, Date.now());
    if (late && !data.acceptPolicy) refuse("Please read the late cancellation policy first.");
    const done = await db.Appointment.updateMany({ id: row.id, status: { $in: UPCOMING } }, { $set: { status: "cancelled", cancelled_reason: "Cancelled by the patient online", late_cancel: late } });
    if (!changed(done)) refuse("This appointment can no longer be cancelled here. Please call the hospital.");
    await auditPortal(portal, person, { action: "update", resourceType: "Appointment", resourceId: row.id, detail: `Cancelled ${whenText(row.scheduled_at)}${late ? " (late, policy shown and accepted)" : ""}` });
    await releaseSlot(db, row);
    return { ok: true };
  });

export const joinWaitlist = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, clinicId: id, clinicianId: z.string().max(60).optional(), replacesId: id.optional() }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person, rules, hidden } = opened;
    const sessions = (await onlineSessions(db, person.tenant_id)).filter((s) => s.clinic_id === data.clinicId && (!data.clinicianId || s.clinician_id === data.clinicianId));
    if (!rules.online || hidden(data.clinicId) || !sessions.length) refuse("This clinic has no online waitlist. Please call the hospital.");
    const old = data.replacesId ? await ownAppointment(opened, data.replacesId) : null;
    const mine = { tenant_id: person.tenant_id, patient_id: person.id, clinic_id: data.clinicId };
    if (await db.WaitlistEntry.count({ ...mine, status: "waiting" })) refuse("You are already on this waitlist.");
    const clinic = await db.Clinic.get(data.clinicId);
    const entry = await db.WaitlistEntry.create({
      ...mine,
      clinic_name: clinic.name,
      clinician_id: data.clinicianId || "",
      clinician_name: data.clinicianId ? sessions[0].clinician_name || "" : "",
      before: old?.scheduled_at || dayBounds(addDays(lagosDay(), rules.days_ahead)).end,
      replaces_id: old?.id || "",
      status: "waiting",
      joined_at: nowIso(),
      joined_by_user_id: portal.user.id,
    });
    await auditPortal(portal, person, { action: "create", resourceType: "WaitlistEntry", resourceId: entry.id, detail: `Joined the waitlist for ${clinic.name}` });
    return { ok: true };
  });

export const leaveWaitlist = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, entryId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { live: true });
    const done = await db.WaitlistEntry.updateMany({ id: data.entryId, patient_id: person.id, status: "waiting" }, { $set: { status: "left" } });
    if (!changed(done)) throw notFound("Waitlist entry");
    await auditPortal(portal, person, { action: "update", resourceType: "WaitlistEntry", resourceId: data.entryId, detail: "Left the waitlist" });
    return { ok: true };
  });
