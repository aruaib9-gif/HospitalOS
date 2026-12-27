import "server-only";
// Appointments and check-in. A booking is capacity-checked against the
// clinician's session; a check-in creates the encounter and exactly one active
// queue ticket, however many receptionists press the button.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  branchScope,
  sharedScope,
  authorize,
  denyForeign,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import { bookedDuringLeave, doctorHours } from "@/server/hospital/availability";
import { BOOKED, UPCOMING, dayBounds, lagosDay, onLeave, slotsFor, weekdayOf, whenText, workingSlots, worksAt } from "@/lib/hospital/bookingCore";
import { ACTIVE_TICKET, issueTicket } from "@/server/hospital/checkin";
import { ageFrom, patientName } from "@/lib/hospital/format";
import { cancelReplaced, releaseSlot } from "@/server/portal/booking";
import { sendToPatient } from "@/server/portal/message";

async function loadClinic(db, staff, clinicId) {
  const clinic = await db.Clinic.get(clinicId).catch(() => null);
  if (!clinic) throw new AccessError("Clinic not found.", "NOT_FOUND", 404);
  if (clinic.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Clinic", clinicId);
  return clinic;
}

const hoursOn = (db, staff, clinic, schedules, date) =>
  doctorHours(db, { tenantId: staff.tenant_id, clinic, clinicianIds: schedules.map((s) => s.clinician_id), from: date, to: date });

const awayText = (hours, session, date) =>
  `${session.clinician_name || "This doctor"} is ${onLeave(hours, session.clinician_id, date) ? "on leave" : "not on the published roster for this clinic's department"} on ${date}.`;

export const getReceptionBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: z.string().max(10).optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const date = data?.date || lagosDay();
    const { start, end } = dayBounds(date);
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };

    const [clinics, toMove, appointments, tickets] = await Promise.all([
      db.Clinic.filter({ tenant_id: staff.tenant_id, ...sharedScope(staff), status: "active" }, { sort: "name", limit: 60 }),
      bookedDuringLeave(db, { tenantId: staff.tenant_id, staff }),
      db.Appointment.filter(
        { ...scope, scheduled_at: { $gte: start, $lt: end } },
        { sort: "scheduled_at", limit: 200 },
      ),
      db.QueueTicket.filter({ ...scope, queue_date: date }, { sort: "checked_in_at", limit: 200 }),
    ]);

    const appointmentRows = asList(appointments);
    const ticketRows = asList(tickets);

    const moveRows = toMove.slice(0, 100);
    const patientIds = [...appointmentRows.map((a) => a.patient_id), ...ticketRows.map((t) => t.patient_id), ...moveRows.map((a) => a.patient_id)];
    const unique = [...new Set(patientIds.filter(Boolean))];
    const patients = unique.length
      ? Object.fromEntries(
          asList(
            await db.Patient.filter(
              { tenant_id: staff.tenant_id, id: { $in: unique } },
              { limit: 500 },
            ),
          ).map((p) => [p.id, p]),
        )
      : {};

    // Queue position is derived from the clinical order but the clinical detail
    // that produced it is not returned to reception.
    const rank = { in_consultation: 0, called: 1, waiting_doctor: 2, triaged: 3, waiting_triage: 4 };
    const ordered = [...ticketRows].sort((a, b) => {
      const byStatus = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (byStatus !== 0) return byStatus;
      const byPriority = (a.priority_level || 4) - (b.priority_level || 4);
      if (byPriority !== 0) return byPriority;
      return String(a.checked_in_at || "").localeCompare(String(b.checked_in_at || ""));
    });
    const position = new Map(ordered.map((t, index) => [t.id, index + 1]));

    return {
      date,
      clinics: asList(clinics),
      to_move_count: toMove.length,
      to_move: moveRows.map((a) => ({
        id: a.id,
        clinic_id: a.clinic_id,
        clinic_name: a.clinic_name,
        clinician_name: a.clinician_name || "The doctor",
        scheduled_at: a.scheduled_at,
        when: whenText(a.scheduled_at),
        patient_id: a.patient_id,
        patient_name: patientName(patients[a.patient_id]),
        mrn: patients[a.patient_id]?.mrn || "",
        phone: patients[a.patient_id]?.phone || "",
      })),
      appointments: appointmentRows.map((a) => {
        const patient = patients[a.patient_id];
        return {
          ...a,
          patient_name: patientName(patient),
          mrn: patient?.mrn || "",
          age: ageFrom(patient?.birth_date),
          sex: patient?.sex || "unknown",
        };
      }),
      tickets: ordered.map((t) => ({
        id: t.id,
        ticket_number: t.ticket_number,
        patient_id: t.patient_id,
        patient_name: patientName(patients[t.patient_id]),
        mrn: patients[t.patient_id]?.mrn || "",
        clinic_name: t.clinic_name,
        status: t.status,
        checked_in_at: t.checked_in_at,
        position: position.get(t.id),
        triaged: t.status !== "waiting_triage",
      })),
      counts: {
        booked: appointmentRows.filter((a) => a.status === "booked" || a.status === "confirmed").length,
        arrived: appointmentRows.filter((a) => a.status === "arrived").length,
        waiting: ticketRows.filter((t) => ACTIVE_TICKET.includes(t.status)).length,
        walk_in: ticketRows.filter((t) => !t.appointment_id).length,
      },
    };
  });

export const getClinicSessions = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ clinicId: z.string().min(1), date: z.string().min(10).max(10) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const clinic = await loadClinic(db, staff, data.clinicId);
    const schedules = asList(
      await db.DoctorSchedule.filter(
        {
          tenant_id: staff.tenant_id,
          clinic_id: clinic.id,
          weekday: weekdayOf(data.date),
          status: "active",
        },
        { sort: "start_time", limit: 20 },
      ),
    );

    const hours = await hoursOn(db, staff, clinic, schedules, data.date);
    const open = schedules.filter((s) => workingSlots(hours, s, data.date).length);

    return {
      clinic: { id: clinic.id, name: clinic.name, code: clinic.code },
      away: [...new Set(schedules.filter((s) => !open.includes(s)).map((s) => awayText(hours, s, data.date)))],
      sessions: open.map((s) => ({
        clinician_id: s.clinician_id,
        clinician_name: s.clinician_name || "Clinician",
        start_time: s.start_time,
        end_time: s.end_time,
        slot_minutes: s.slot_minutes,
        capacity: s.capacity,
      })),
    };
  });

export const getSessionSlots = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(
    z.object({
      clinicId: z.string().min(1),
      clinicianId: z.string().min(1),
      date: z.string().min(10).max(10),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const clinic = await loadClinic(db, staff, data.clinicId);
    const schedules = asList(
      await db.DoctorSchedule.filter(
        {
          tenant_id: staff.tenant_id,
          clinic_id: clinic.id,
          clinician_id: data.clinicianId,
          weekday: weekdayOf(data.date),
          status: "active",
        },
        { sort: "start_time", limit: 5 },
      ),
    );
    if (!schedules.length) {
      return { slots: [], capacity: 0, booked: 0, session: null, message: "No session on that day." };
    }

    // A doctor can hold a morning and an afternoon session on the same day.
    const hours = await hoursOn(db, staff, clinic, schedules, data.date);
    const open = schedules.filter((s) => workingSlots(hours, s, data.date).length);
    if (!open.length) {
      return { slots: [], capacity: 0, booked: 0, session: null, message: awayText(hours, schedules[0], data.date) };
    }
    const slots = open.flatMap((s) => workingSlots(hours, s, data.date));
    const taken = asList(
      await db.Appointment.filter(
        {
          tenant_id: staff.tenant_id,
          clinic_id: clinic.id,
          clinician_id: data.clinicianId,
          scheduled_at: { $in: slots },
          status: { $in: BOOKED },
        },
        { limit: 100 },
      ),
    ).map((a) => a.scheduled_at);

    return {
      slots: slots.map((at) => ({ at, taken: taken.includes(at) })),
      capacity: open.reduce((sum, s) => sum + (Number(s.capacity) || 0), 0),
      booked: taken.length,
      session: {
        start_time: open[0].start_time,
        end_time: open[open.length - 1].end_time,
        slot_minutes: open[0].slot_minutes,
        clinician_name: open[0].clinician_name,
      },
      message: "",
    };
  });

export const bookAppointment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      clinicId: z.string().min(1),
      clinicianId: z.string().min(1),
      scheduledAt: z.string().min(10).max(40),
      reason: z.string().max(200).optional(),
      overbookReason: z.string().max(200).optional(),
      replacesId: z.string().max(60).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const clinic = await loadClinic(db, staff, data.clinicId);
    const { patient } = await loadPatient(db, staff, data.patientId);
    if (data.replacesId) {
      const old = await db.Appointment.get(data.replacesId).catch(() => null);
      if (!old || old.tenant_id !== staff.tenant_id || old.patient_id !== patient.id || !UPCOMING.includes(old.status)) {
        throw new AccessError("The appointment you are moving is no longer open. Refresh the page.", "BAD_STATE", 400);
      }
    }

    const scheduled = new Date(data.scheduledAt);
    if (Number.isNaN(scheduled.getTime())) {
      throw new AccessError("That appointment time is not a valid date.", "BAD_DATE", 400);
    }
    const dateKey = lagosDay(scheduled.toISOString());

    const schedules = asList(
      await db.DoctorSchedule.filter(
        {
          tenant_id: staff.tenant_id,
          clinic_id: clinic.id,
          clinician_id: data.clinicianId,
          weekday: weekdayOf(dateKey),
          status: "active",
        },
        { sort: "start_time", limit: 5 },
      ),
    );
    if (!schedules.length) {
      throw new AccessError(
        `${clinic.name} has no session for that clinician on ${dateKey}.`,
        "NO_SESSION",
        400,
      );
    }

    const session = schedules.find((s) => slotsFor(s, dateKey).includes(scheduled.toISOString()));
    if (!session) {
      const all = schedules.flatMap((s) => slotsFor(s, dateKey));
      return {
        ok: false,
        reason: "SLOT_NOT_IN_SESSION",
        message: "That time is not one of the session's slots.",
        slots: all,
      };
    }

    const hours = await hoursOn(db, staff, clinic, [session], dateKey);
    if (!worksAt(hours, session, scheduled.toISOString())) {
      throw new AccessError(
        workingSlots(hours, session, dateKey).length ? "That time is outside the doctor's rostered shift." : awayText(hours, session, dateKey),
        "NOT_ROSTERED",
        400,
      );
    }

    const slots = slotsFor(session, dateKey);
    const booked = asList(
      await db.Appointment.filter(
        {
          tenant_id: staff.tenant_id,
          clinic_id: clinic.id,
          clinician_id: data.clinicianId,
          scheduled_at: { $in: slots },
          status: { $in: BOOKED },
        },
        { limit: 100 },
      ),
    );
    const takenTimes = booked.map((a) => a.scheduled_at);
    const free = slots.filter((s) => !takenTimes.includes(s) && worksAt(hours, session, s));
    const nextFree = free.find((s) => s > scheduled.toISOString()) || free[0] || null;

    if (takenTimes.includes(scheduled.toISOString())) {
      return {
        ok: false,
        reason: "SLOT_TAKEN",
        message: "That slot has just been taken.",
        nextFree,
        slots: free,
      };
    }

    if (booked.some((a) => a.patient_id === patient.id)) {
      return {
        ok: false,
        reason: "DUPLICATE_PATIENT",
        message: "This patient already has an appointment in that session.",
        nextFree,
        slots: free,
      };
    }

    const capacity = Number(session.capacity) || slots.length;
    if (booked.length >= capacity && !(data.overbookReason || "").trim()) {
      return {
        ok: false,
        reason: "SESSION_FULL",
        message: `That session is full (${booked.length}/${capacity}). Overbooking needs a reason.`,
        needsOverbook: true,
        nextFree,
        capacity,
        booked: booked.length,
        slots: free,
      };
    }

    const appointment = await db.Appointment.create({
      tenant_id: staff.tenant_id,
      branch_id: session.branch_id || clinic.branch_id || staff.branch_id || "",
      clinic_id: clinic.id,
      clinic_name: clinic.name,
      clinician_id: data.clinicianId,
      clinician_name: session.clinician_name || "",
      patient_id: patient.id,
      scheduled_at: scheduled.toISOString(),
      slot_minutes: Number(session.slot_minutes) || 20,
      status: "booked",
      reason: data.reason || "",
      overbook_reason: (data.overbookReason || "").trim(),
      notes: "",
      booked_by_id: staff.user_id,
      booked_by_name: staff.full_name,
      booked_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Appointment",
      resourceId: appointment.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "booking",
      detail: `${clinic.name} with ${session.clinician_name || "clinician"} on ${dateKey}${
        appointment.overbook_reason ? ` (overbooked: ${appointment.overbook_reason})` : ""
      }`,
    });

    if (data.replacesId) {
      await cancelReplaced(db, { ...appointment, replaces_id: data.replacesId });
      await sendToPatient(db, appointment, { category: "service", kind: "appointment_moved", text: `The hospital moved your appointment to ${whenText(appointment.scheduled_at)}. Call the hospital if this does not suit you.` });
    }

    return { ok: true, appointment };
  });

export const setAppointmentStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      appointmentId: z.string().min(1),
      status: z.enum(["confirmed", "cancelled", "no_show"]),
      reason: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const action = data.status === "confirmed" ? "appointment.book" : "appointment.cancel";
    const { staff } = await authorize(db, context.user, { action });

    const appointment = await db.Appointment.get(data.appointmentId).catch(() => null);
    if (!appointment) throw new AccessError("Appointment not found.", "NOT_FOUND", 404);
    if (appointment.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "Appointment", data.appointmentId);
    }
    if (appointment.status === "arrived" || appointment.status === "completed") {
      throw new AccessError(
        "This patient has already arrived. Close the visit from the queue instead.",
        "BAD_STATE",
        400,
      );
    }

    const updated = await db.Appointment.update(appointment.id, {
      status: data.status,
      cancelled_reason: data.reason || appointment.cancelled_reason || "",
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Appointment",
      resourceId: appointment.id,
      patientId: appointment.patient_id,
      purpose: "booking",
      detail: `Appointment marked ${data.status.replace(/_/g, " ")}${data.reason ? `: ${data.reason}` : ""}`,
    });

    if (data.status === "cancelled" && appointment.status !== "cancelled" && appointment.scheduled_at > new Date().toISOString()) {
      await sendToPatient(db, appointment, { category: "service", kind: "appointment_cancelled", text: `The hospital cancelled the appointment on ${whenText(appointment.scheduled_at)}. Call the hospital or book again.` });
      await releaseSlot(db, appointment);
    }

    return updated;
  });

// Check-in and walk-in registration. Both issue exactly one active ticket.
export const checkIn = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      appointmentId: z.string().optional(),
      patientId: z.string().optional(),
      clinicId: z.string().optional(),
      clinicianId: z.string().optional(),
      clientRef: z.string().max(60).optional(),
      templateKey: z.string().max(40).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.checkin" });

    let appointment = null;
    if (data.appointmentId) {
      appointment = await db.Appointment.get(data.appointmentId).catch(() => null);
      if (!appointment) throw new AccessError("Appointment not found.", "NOT_FOUND", 404);
      if (appointment.tenant_id !== staff.tenant_id) {
        await denyForeign(db, staff, "Appointment", data.appointmentId);
      }
      if (appointment.status === "cancelled" || appointment.status === "no_show") {
        throw new AccessError(
          "This appointment was cancelled. Register the patient as a walk-in instead.",
          "BAD_STATE",
          400,
        );
      }
    }

    const patientId = appointment ? appointment.patient_id : data.patientId;
    const clinicId = appointment ? appointment.clinic_id : data.clinicId;
    if (!patientId || !clinicId) {
      throw new AccessError("Choose a patient and a clinic.", "BAD_REQUEST", 400);
    }

    const clinic = await loadClinic(db, staff, clinicId);
    const { patient } = await loadPatient(db, staff, patientId);
    return issueTicket(db, staff, { patient, clinic, appointment, clinicianId: data.clinicianId, clientRef: data.clientRef, templateKey: data.templateKey });
  });
