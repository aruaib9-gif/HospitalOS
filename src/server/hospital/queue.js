import "server-only";
// The outpatient queue. Three different callers, three different projections:
// a receptionist never receives clinical detail, a triage nurse does, and a
// doctor receives the priority order plus the numbers behind it.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  branchScope,
  sharedScope,
  authorize,
  denyForeign,
  writeAudit,
} from "@/server/hospital/access";
import { ageFrom, patientName } from "@/lib/hospital/format";
import { claimStep, flowChanged } from "@/server/hospital/flow";
import { assessTriage, urgencyFor, vitalSummary } from "@/lib/hospital/triage";

const LAGOS = "Africa/Lagos";
const WAIT_BREACH_MINUTES = 60;

const lagosDay = (iso = new Date().toISOString()) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: LAGOS });

const minutesBetween = (fromIso, toIso = new Date().toISOString()) => {
  if (!fromIso) return null;
  const from = new Date(fromIso).getTime();
  if (Number.isNaN(from)) return null;
  return Math.max(0, Math.round((new Date(toIso).getTime() - from) / 60_000));
};


async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: unique } }, { limit: 200 }),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

async function loadTicket(db, staff, ticketId) {
  const ticket = await db.QueueTicket.get(ticketId).catch(() => null);
  if (!ticket) throw new AccessError("Queue ticket not found.", "NOT_FOUND", 404);
  if (ticket.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "QueueTicket", ticketId);
  if (staff.branchIds && ticket.branch_id && !staff.branchIds.includes(ticket.branch_id)) {
    await denyForeign(db, staff, "QueueTicket", ticketId);
  }
  return ticket;
}

const urgencyToTriage = (level) => (level <= 2 ? "emergency" : level === 3 ? "urgent" : "routine");

export const getTriageWorklist = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "triage.record" });

    const today = lagosDay();
    const tickets = asList(
      await db.QueueTicket.filter(
        {
          tenant_id: staff.tenant_id,
          ...branchScope(staff),
          queue_date: today,
          status: { $in: ["waiting_triage", "waiting_doctor"] },
        },
        { sort: "checked_in_at", limit: 120 },
      ),
    );
    const patients = await patientsById(db, staff.tenant_id, tickets.map((t) => t.patient_id));

    const triageIds = tickets.map((t) => t.triage_id).filter(Boolean);
    const assessments = triageIds.length
      ? asList(
          await db.TriageAssessment.filter(
            { tenant_id: staff.tenant_id, id: { $in: triageIds } },
            { limit: 120 },
          ),
        )
      : [];
    const byId = Object.fromEntries(assessments.map((a) => [a.id, a]));

    const rows = tickets.map((ticket) => {
      const patient = patients[ticket.patient_id];
      const triage = byId[ticket.triage_id] || null;
      return {
        ...ticket,
        patient_name: patientName(patient),
        mrn: patient?.mrn || "",
        age: ageFrom(patient?.birth_date),
        sex: patient?.sex || "unknown",
        allergies: patient?.allergies || [],
        restricted: !!patient?.restricted,
        wait_minutes: minutesBetween(ticket.checked_in_at),
        triage: triage
          ? {
              urgency_level: triage.urgency_level,
              urgency_label: triage.urgency_label,
              early_warning_score: triage.early_warning_score,
              early_warning_inputs: triage.early_warning_inputs || [],
              observations: triage.observations || [],
              triaged_by_name: triage.triaged_by_name,
              triaged_at: triage.triaged_at,
            }
          : null,
      };
    });

    return {
      waiting: rows
        .filter((r) => r.status === "waiting_triage")
        .sort((a, b) => String(a.checked_in_at).localeCompare(String(b.checked_in_at))),
      triaged: rows.filter((r) => r.status === "waiting_doctor"),
      breach_minutes: WAIT_BREACH_MINUTES,
    };
  });

export const recordTriage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      ticketId: z.string().min(1),
      chiefComplaint: z.string().min(3).max(400),
      observations: z.object({
        temperature: z.string().max(8).optional(),
        heart_rate: z.string().max(8).optional(),
        resp_rate: z.string().max(8).optional(),
        spo2: z.string().max(8).optional(),
        systolic: z.string().max(8).optional(),
        diastolic: z.string().max(8).optional(),
        weight: z.string().max(8).optional(),
      }),
      chosenLevel: z.number().min(1).max(5).optional(),
      overrideReason: z.string().max(200).optional(),
      notes: z.string().max(600).optional(),
      clientRef: z.string().max(60).optional(),
      capturedAt: z.string().max(40).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "triage.record" });

    const ticket = await loadTicket(db, staff, data.ticketId);
    if (!["waiting_triage", "triaged", "waiting_doctor"].includes(ticket.status)) {
      throw new AccessError(
        "This patient has already been called. Re-triage is only possible while they are waiting.",
        "BAD_STATE",
        400,
      );
    }

    if (data.clientRef) {
      const duplicate = asList(
        await db.TriageAssessment.filter(
          { tenant_id: staff.tenant_id, client_ref: data.clientRef },
          { limit: 1 },
        ),
      );
      if (duplicate.length) {
        return { assessment: duplicate[0], ticket, duplicate: true };
      }
    }

    // A patient standing in front of the nurse is triaged whatever the record's
    // restriction flag says; the access is audited either way.
    const patient = await db.Patient.get(ticket.patient_id).catch(() => null);
    if (!patient || patient.tenant_id !== staff.tenant_id) {
      throw new AccessError("Patient record not found.", "NOT_FOUND", 404);
    }

    const age = ageFrom(patient.birth_date);
    const result = assessTriage({
      ageYears: age,
      values: data.observations || {},
      chosenLevel: data.chosenLevel,
      overrideReason: data.overrideReason,
    });

    if (!result.ok) {
      throw new AccessError(result.errors.join(" "), "IMPLAUSIBLE", 400);
    }

    const now = new Date();
    const capturedRaw = data.capturedAt ? new Date(data.capturedAt) : now;
    const captured =
      Number.isNaN(capturedRaw.getTime()) ||
      capturedRaw.getTime() > now.getTime() + 300_000 ||
      capturedRaw.getTime() < now.getTime() - 43_200_000
        ? now
        : capturedRaw;

    const assessment = await db.TriageAssessment.create({
      tenant_id: staff.tenant_id,
      branch_id: ticket.branch_id || "",
      patient_id: ticket.patient_id,
      queue_ticket_id: ticket.id,
      encounter_id: ticket.encounter_id || "",
      chief_complaint: data.chiefComplaint.trim(),
      observations: result.observations,
      urgency_level: result.level,
      urgency_label: result.urgency.label,
      computed_level: result.computed,
      override_reason: (data.overrideReason || "").trim(),
      early_warning_score: result.score,
      early_warning_inputs: result.inputs,
      age_years: age ?? null,
      weight_kg: data.observations?.weight ? Number(data.observations.weight) : null,
      notes: data.notes || "",
      supersedes_id: ticket.triage_id || "",
      client_ref: data.clientRef || "",
      captured_at: captured.toISOString(),
      triaged_by_id: staff.user_id,
      triaged_by_name: staff.full_name,
      triaged_at: now.toISOString(),
    });

    const updated = await db.QueueTicket.update(ticket.id, {
      status: "waiting_doctor",
      triaged_at: captured.toISOString(),
      triage_id: assessment.id,
      triaged_by_name: staff.full_name,
      priority_level: result.level,
      priority_label: result.urgency.label,
      chief_complaint: data.chiefComplaint.trim(),
    });

    if (ticket.encounter_id) {
      await db.Encounter.update(ticket.encounter_id, {
        triage: urgencyToTriage(result.level),
        chief_complaint: data.chiefComplaint.trim(),
        vitals: vitalSummary(data.observations || {}),
        vitals_recorded_by: staff.full_name,
        vitals_recorded_at: captured.toISOString(),
      });
    }

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "TriageAssessment",
      resourceId: assessment.id,
      patientId: ticket.patient_id,
      patientMrn: patient.mrn || "",
      purpose: "triage",
      detail: `${ticket.ticket_number} triaged ${result.urgency.label} (EWS ${result.score})${
        result.redFlag ? ` — red flag: ${result.redFlag.reason}` : ""
      }${patient.restricted ? " — restricted record" : ""}`,
    });

    await flowChanged(db, staff.tenant_id, ticket.patient_id);
    return { assessment, ticket: updated, duplicate: false };
  });

export const getDoctorQueue = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "queue.call" });

    const today = lagosDay();
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff), queue_date: today };

    // A doctor sees the clinics they hold a session in today; anyone else
    // calling the queue sees every clinic in their branch.
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const mySessions = asList(
      await db.DoctorSchedule.filter(
        { tenant_id: staff.tenant_id, clinician_id: staff.user_id, weekday, status: "active" },
        { limit: 20 },
      ),
    );
    const clinicFilter = mySessions.length
      ? { ...scope, clinic_id: { $in: [...new Set(mySessions.map((s) => s.clinic_id))] } }
      : scope;

    const tickets = asList(
      await db.QueueTicket.filter(
        { ...clinicFilter, status: { $in: ["waiting_doctor", "called", "in_consultation", "done"] } },
        { sort: "triaged_at", limit: 120 },
      ),
    );
    const patients = await patientsById(db, staff.tenant_id, tickets.map((t) => t.patient_id));

    const triageIds = tickets.map((t) => t.triage_id).filter(Boolean);
    const assessments = triageIds.length
      ? asList(
          await db.TriageAssessment.filter(
            { tenant_id: staff.tenant_id, id: { $in: triageIds } },
            { limit: 120 },
          ),
        )
      : [];
    const byId = Object.fromEntries(assessments.map((a) => [a.id, a]));

    const rows = tickets.map((ticket) => {
      const patient = patients[ticket.patient_id];
      const triage = byId[ticket.triage_id] || null;
      const waitFrom = ticket.triaged_at || ticket.checked_in_at;
      const wait = minutesBetween(waitFrom);
      return {
        ...ticket,
        patient_name: patientName(patient),
        mrn: patient?.mrn || "",
        age: ageFrom(patient?.birth_date),
        sex: patient?.sex || "unknown",
        allergies: patient?.allergies || [],
        wait_minutes: wait,
        breach: ticket.status === "waiting_doctor" && wait !== null && wait > WAIT_BREACH_MINUTES,
        triage: triage
          ? {
              urgency_level: triage.urgency_level,
              urgency_label: triage.urgency_label,
              early_warning_score: triage.early_warning_score,
              early_warning_inputs: triage.early_warning_inputs || [],
              observations: triage.observations || [],
              notes: triage.notes,
              triaged_by_name: triage.triaged_by_name,
              triaged_at: triage.triaged_at,
            }
          : null,
      };
    });

    const order = { called: 0, in_consultation: 1, waiting_doctor: 2, done: 3 };
    rows.sort((a, b) => {
      const byStatus = (order[a.status] ?? 9) - (order[b.status] ?? 9);
      if (byStatus !== 0) return byStatus;
      const byPriority = (a.priority_level || 4) - (b.priority_level || 4);
      if (byPriority !== 0) return byPriority;
      return String(a.triaged_at || a.checked_in_at).localeCompare(
        String(b.triaged_at || b.checked_in_at),
      );
    });

    return {
      rows,
      waiting: rows.filter((r) => r.status === "waiting_doctor").length,
      breaches: rows.filter((r) => r.breach).length,
      seen_today: rows.filter((r) => r.status === "done").length,
      breach_minutes: WAIT_BREACH_MINUTES,
      clinics: asList(
        await db.Clinic.filter(
          { tenant_id: staff.tenant_id, ...sharedScope(staff), status: "active" },
          { sort: "name", limit: 60 },
        ),
      ),
    };
  });

export const callNext = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ clinicId: z.string().optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "queue.call" });

    const today = lagosDay();
    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff), queue_date: today };

    const mine = asList(
      await db.QueueTicket.filter(
        { ...scope, status: "called", called_by_name: staff.full_name },
        { limit: 1 },
      ),
    );
    if (mine.length) {
      return { alreadyCalled: true, ticket: mine[0] };
    }

    const filter = { ...scope, status: "waiting_doctor" };
    if (data?.clinicId) filter.clinic_id = data.clinicId;

    const waiting = asList(
      await db.QueueTicket.filter(filter, { sort: "triaged_at", limit: 60 }),
    );
    if (!waiting.length) return { alreadyCalled: false, ticket: null };

    waiting.sort((a, b) => {
      const byPriority = (a.priority_level || 4) - (b.priority_level || 4);
      if (byPriority !== 0) return byPriority;
      return String(a.triaged_at || a.checked_in_at).localeCompare(
        String(b.triaged_at || b.checked_in_at),
      );
    });

    // Same lock as the room panel, so this queue and a consulting room can never
    // call one patient twice. A room this doctor has open is used for the call.
    const [stepRows, journeyRows, roomRows] = await Promise.all([
      db.JourneyStep.filter({ tenant_id: staff.tenant_id, journey_date: today, key: "consult" }, { limit: 1000 }),
      db.VisitJourney.filter({ tenant_id: staff.tenant_id, journey_date: today, status: "active" }, { limit: 1000 }),
      db.ServicePoint.filter({ tenant_id: staff.tenant_id, current_staff_id: staff.user_id, is_active: true }, { limit: 1 }),
    ]);
    const steps = asList(stepRows);
    const journeys = asList(journeyRows);
    const room = asList(roomRows)[0];
    if (room && (room.current_step_id || room.status !== "open")) {
      throw new AccessError(
        room.status === "paused" ? "Your room is paused. Resume it in My room first." : "Finish with the patient in My room first.",
        "ROOM_BUSY",
        400,
      );
    }
    let next = null;
    for (const ticket of waiting) {
      const journey = journeys.find((j) => j.queue_ticket_id === ticket.id);
      if (journey) {
        const step = steps.find((s) => s.journey_id === journey.id);
        if (step?.state === "ready" && (await claimStep(db, staff, { journey, step, point: room }))) next = ticket;
      } else {
        const won = await db.QueueTicket.updateMany(
          { id: ticket.id, status: "waiting_doctor" },
          { $set: { status: "called", called_at: new Date().toISOString(), called_by_name: staff.full_name } },
        );
        if (won.updated) next = ticket;
      }
      if (next) break;
    }
    if (!next) return { alreadyCalled: false, ticket: null };
    const updated = await db.QueueTicket.get(next.id);
    await flowChanged(db, staff.tenant_id, next.patient_id);

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "QueueTicket",
      resourceId: next.id,
      patientId: next.patient_id,
      purpose: "consultation",
      detail: `${next.ticket_number} called (priority ${next.priority_label || "green"})`,
    });

    return { alreadyCalled: false, ticket: updated, remaining: waiting.length - 1 };
  });

export const setQueueStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      ticketId: z.string().min(1),
      status: z.enum(["in_consultation", "done", "left_unseen"]),
      outcome: z.enum(["completed", "referred", "admitted", "left_unseen"]).optional(),
      reason: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "queue.call" });

    const ticket = await loadTicket(db, staff, data.ticketId);
    const allowed =
      data.status === "in_consultation"
        ? ticket.status === "called"
        : data.status === "done"
          ? ticket.status === "in_consultation"
          : ["waiting_triage", "triaged", "waiting_doctor", "called", "in_consultation"].includes(
              ticket.status,
            );
    if (!allowed) {
      throw new AccessError(
        `A ticket that is ${ticket.status.replace(/_/g, " ")} cannot move to ${data.status.replace(/_/g, " ")}.`,
        "BAD_TRANSITION",
        400,
      );
    }

    const now = new Date().toISOString();
    const patch = { status: data.status };
    if (data.status === "in_consultation") {
      patch.started_at = now;
      patch.called_at = ticket.called_at || now;
    } else {
      patch.done_at = now;
      patch.outcome = data.outcome || (data.status === "left_unseen" ? "left_unseen" : "completed");
    }

    const updated = await db.QueueTicket.update(ticket.id, patch);

    if (ticket.encounter_id) {
      const encounterPatch = {};
      if (data.status === "in_consultation") {
        encounterPatch.status = "in_consultation";
        if (staff.staff_role === "doctor" || !ticket.encounter_id) {
          encounterPatch.clinician_id = staff.user_id;
          encounterPatch.clinician_name = staff.full_name;
        }
      } else if (data.status === "done") {
        encounterPatch.status = "completed";
        encounterPatch.ended_at = now;
      } else {
        encounterPatch.status = "cancelled";
        encounterPatch.ended_at = now;
      }
      await db.Encounter.update(ticket.encounter_id, encounterPatch);
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "QueueTicket",
      resourceId: ticket.id,
      patientId: ticket.patient_id,
      purpose: "consultation",
      detail: `${ticket.ticket_number} → ${data.status.replace(/_/g, " ")}${
        data.outcome ? ` (${data.outcome})` : ""
      }${data.reason ? `: ${data.reason}` : ""}`,
    });

    await flowChanged(db, staff.tenant_id, ticket.patient_id);
    return updated;
  });

export const getTicketTriage = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ ticketId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "triage.record" });

    const ticket = await loadTicket(db, staff, data.ticketId);
    if (!ticket.triage_id) return { ticket, assessment: null };

    const assessment = await db.TriageAssessment.get(ticket.triage_id).catch(() => null);
    if (!assessment || assessment.tenant_id !== staff.tenant_id) {
      return { ticket, assessment: null };
    }
    return { ticket, assessment, urgency: urgencyFor(assessment.urgency_level) };
  });