import "server-only";
// Appointments and check-in. A booking is capacity-checked against the
// clinician's session; a check-in creates the encounter and exactly one active
// queue ticket, however many receptionists press the button.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import { ageFrom, patientName } from "@/lib/hospital/format";

const LAGOS = "Africa/Lagos";
const OFFSET_MIN = 60; // Nigeria keeps one offset all year: UTC+1, no DST.
const ACTIVE_TICKET = ["waiting_triage", "triaged", "waiting_doctor", "called", "in_consultation"];
const BOOKED = ["booked", "confirmed", "arrived"];

export const lagosDay = (iso = new Date().toISOString()) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: LAGOS });

export const dayBounds = (dateKey) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, d, 0, -OFFSET_MIN)).toISOString();
  const end = new Date(new Date(start).getTime() + 86_400_000).toISOString();
  return { start, end };
};

const weekdayOf = (dateKey) => new Date(`${dateKey}T00:00:00Z`).getUTCDay();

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

async function loadClinic(db, staff, clinicId) {
  const clinic = await db.Clinic.get(clinicId).catch(() => null);
  if (!clinic) throw new AccessError("Clinic not found.", "NOT_FOUND", 404);
  if (clinic.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Clinic", clinicId);
  return clinic;
}

async function heldOnAccount(db, tenantId, patientId) {
  const rows = asList(
    await db.Payment.filter(
      { tenant_id: tenantId, patient_id: patientId },
      { sort: "-received_at", limit: 200 },
    ),
  );
  return rows.reduce((sum, p) => {
    const amount = Number(p.amount_kobo) || 0;
    if (p.type === "deposit") return sum + amount;
    if (p.type === "settlement" && p.funding === "deposit") return sum - amount;
    if (p.type === "refund" && p.funding === "deposit") return sum + amount;
    return sum;
  }, 0);
}

const branchScope = (staff) =>
  staff.branchIds ? { branch_id: { $in: staff.branchIds } } : {};

export const getReceptionBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: z.string().max(10).optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const date = data?.date || lagosDay();
    const { start, end } = dayBounds(date);
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };

    const [clinics, schedules, appointments, tickets] = await Promise.all([
      db.Clinic.filter({ ...scope, status: "active" }, { sort: "name", limit: 60 }),
      db.DoctorSchedule.filter(
        { ...scope, status: "active", weekday: weekdayOf(date) },
        { sort: "start_time", limit: 100 },
      ),
      db.Appointment.filter(
        { ...scope, scheduled_at: { $gte: start, $lt: end } },
        { sort: "scheduled_at", limit: 200 },
      ),
      db.QueueTicket.filter({ ...scope, queue_date: date }, { sort: "checked_in_at", limit: 200 }),
    ]);

    const appointmentRows = asList(appointments);
    const ticketRows = asList(tickets);

    const patientIds = [...appointmentRows.map((a) => a.patient_id), ...ticketRows.map((t) => t.patient_id)];
    const unique = [...new Set(patientIds.filter(Boolean))];
    const patients = unique.length
      ? Object.fromEntries(
          asList(
            await db.Patient.filter(
              { tenant_id: staff.tenant_id, id: { $in: unique } },
              { limit: 200 },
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
      schedules: asList(schedules),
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

    return {
      clinic: { id: clinic.id, name: clinic.name, code: clinic.code },
      sessions: schedules.map((s) => ({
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

    const schedule = schedules[0];
    const slots = slotsFor(schedule, data.date);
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
      capacity: Number(schedule.capacity) || 0,
      booked: taken.length,
      session: {
        start_time: schedule.start_time,
        end_time: schedule.end_time,
        slot_minutes: schedule.slot_minutes,
        clinician_name: schedule.clinician_name,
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
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.book" });

    const clinic = await loadClinic(db, staff, data.clinicId);
    const { patient } = await loadPatient(db, staff, data.patientId);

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
    const free = slots.filter((s) => !takenTimes.includes(s));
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
      branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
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
    const today = lagosDay();

    const existing = asList(
      await db.QueueTicket.filter(
        {
          tenant_id: staff.tenant_id,
          patient_id: patient.id,
          clinic_id: clinic.id,
          queue_date: today,
          status: { $in: ACTIVE_TICKET },
        },
        { limit: 1 },
      ),
    );
    if (existing.length) {
      return { existing: true, ticket: existing[0], encounter: null, prepay: null };
    }

    const branchId = appointment?.branch_id || staff.branch_id || (staff.branchIds ? staff.branchIds[0] : "");
    const now = new Date().toISOString();

    const encounter = await db.Encounter.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      patient_id: patient.id,
      encounter_number: `OPD-${Date.now().toString(36).toUpperCase()}`,
      type: "opd",
      department: clinic.name,
      clinician_id: appointment?.clinician_id || data.clinicianId || "",
      clinician_name: appointment?.clinician_name || "",
      status: "waiting",
      triage: "routine",
      chief_complaint: appointment?.reason || "",
      started_at: now,
    });

    const issued = await db.QueueTicket.count({
      tenant_id: staff.tenant_id,
      clinic_id: clinic.id,
      queue_date: today,
    });
    const sequence = issued + 1;
    const ticketNumber = `${(clinic.code || "OPD").toUpperCase()}-${String(sequence).padStart(3, "0")}`;

    const ticket = await db.QueueTicket.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      clinic_id: clinic.id,
      clinic_name: clinic.name,
      clinic_code: (clinic.code || "OPD").toUpperCase(),
      patient_id: patient.id,
      encounter_id: encounter.id,
      appointment_id: appointment?.id || "",
      ticket_number: ticketNumber,
      queue_date: today,
      sequence,
      priority_level: 4,
      priority_label: "green",
      status: "waiting_triage",
      chief_complaint: appointment?.reason || "",
      checked_in_at: now,
      checked_in_by_name: staff.full_name,
      client_ref: data.clientRef || "",
    });

    if (appointment) {
      await db.Appointment.update(appointment.id, {
        status: "arrived",
        arrived_at: now,
        queue_ticket_id: ticket.id,
        encounter_id: encounter.id,
      });
    }

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "QueueTicket",
      resourceId: ticket.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "check-in",
      detail: `${ticketNumber} issued at ${clinic.name}${appointment ? " from a booked appointment" : " as a walk-in"}`,
    });

    // Step 8 hook: the payer check happens here, but never blocks triage.
    const held = await heldOnAccount(db, staff.tenant_id, patient.id);
    const prepay = {
      payer_type: patient.payer_type || "self_pay",
      hmo_name: patient.hmo_name || "",
      deposit_balance_kobo: held,
      needs_prepayment: (patient.payer_type || "self_pay") === "self_pay" && held <= 0,
    };

    return { existing: false, ticket, encounter, prepay };
  });