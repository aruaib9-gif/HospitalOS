import "server-only";
// The room panel: one member of staff, one room, one patient at a time.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, denyForeign, writeAudit } from "@/server/hospital/access";
import { ageFrom, patientName } from "@/lib/hospital/format";
import { LIVE, SERVICE_TYPES, TERMINAL, delivers, eligible, isWorking, minutesBetween, rankSteps } from "@/lib/hospital/flowCore";
import {
  claimNext,
  claimStep,
  closePoint,
  flowChanged,
  flowSetting,
  loadFacts,
  logCall,
  markNoShow,
  notice,
  refreshFlow,
  refreshIfStale,
  releaseRoom,
  returnToQueue,
  today,
  viewDay,
} from "@/server/hospital/flow";

const nowIso = () => new Date().toISOString();
const inBranch = (staff, row) => !staff.branchIds || !row.branch_id || staff.branchIds.includes(row.branch_id);
const allowedTypes = (permissions, point) =>
  (point.service_types || []).filter((t) => SERVICE_TYPES[t]?.perms.some((p) => permissions.has(p)));

const roomOf = async (db, staff) =>
  asList(await db.ServicePoint.filter({ tenant_id: staff.tenant_id, current_staff_id: staff.user_id, is_active: true }, { limit: 1 }))[0] || null;

async function requireRoom(db, context) {
  const { staff, actor } = await authorize(db, context.user, { action: "flow.room" });
  const point = await roomOf(db, staff);
  if (!point) throw new AccessError("Choose your room first.", "NO_ROOM", 400);
  // Someone who lost a role since opening the room cannot keep calling for it.
  const types = allowedTypes(actor.permissions, point);
  return { staff, point: { ...point, service_types: types, current_types: types } };
}

async function currentPatient(db, staff, point) {
  if (!point.current_step_id) throw new AccessError("No patient is with this room.", "NO_PATIENT", 400);
  const step = await db.JourneyStep.get(point.current_step_id);
  if (step.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "JourneyStep", step.id);
  if (!LIVE.has(step.state)) throw new AccessError("This patient has already moved on. Refresh the page.", "BAD_STATE", 409);
  return { step, journey: await db.VisitJourney.get(step.journey_id) };
}

const stepAudit = (db, staff, journey, step, detail) =>
  writeAudit(db, staff, { action: "update", resourceType: "JourneyStep", resourceId: step.id, patientId: journey.patient_id, purpose: "patient flow", detail: `${journey.ticket_number}: ${detail}` });

export const getRoom = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "flow.room", live: true });
    await refreshIfStale(db, staff.tenant_id);

    const [{ points, steps, journeys }, setting] = await Promise.all([viewDay(db, staff.tenant_id), flowSetting(db, staff.tenant_id)]);
    const mine = points.find((p) => p.current_staff_id === staff.user_id) || null;
    const settings = { arrival_minutes: setting.arrival_minutes, max_recalls: setting.max_recalls };

    if (!mine) {
      const shifts = asList(
        await db.RosterAssignment.filter({ tenant_id: staff.tenant_id, staff_id: staff.id, date: today(), status: { $in: ["published", "changed"] } }, { limit: 5 }),
      );
      const rosterUnits = new Set(shifts.map((s) => s.unit_id));
      return {
        settings,
        room: null,
        choices: points
          .filter((p) => inBranch(staff, p) && allowedTypes(actor.permissions, p).length)
          .map((p) => ({ id: p.id, name: p.name, floor: p.floor || "", services: allowedTypes(actor.permissions, p).map((t) => SERVICE_TYPES[t].label), taken_by: p.current_staff_name || "", rostered: !!p.unit_id && rosterUnits.has(p.unit_id) })),
      };
    }

    const types = allowedTypes(actor.permissions, mine);
    const room = { ...mine, service_types: types, current_types: types };
    const journeyById = Object.fromEntries(journeys.filter((j) => j.status === "active").map((j) => [j.id, j]));
    const queue = rankSteps(steps.filter((s) => s.state === "ready" && eligible(room, s, points)), journeyById, setting, nowIso());
    const free = queue.filter((r) => !r.journey.active_step_id);

    let current = null;
    if (mine.current_step_id) {
      const step = await db.JourneyStep.get(mine.current_step_id);
      const journey = await db.VisitJourney.get(step.journey_id);
      const patient = await db.Patient.get(journey.patient_id);
      const done = steps.filter((s) => s.journey_id === journey.id && s.state === "completed");
      const clinical = actor.permissions.has("emr.view") || actor.permissions.has("triage.record");
      const ticket = clinical && journey.queue_ticket_id ? await db.QueueTicket.get(journey.queue_ticket_id) : null;
      current = {
        step_id: step.id,
        state: step.state,
        service: step.label,
        service_type: step.service_type,
        ticket_number: journey.ticket_number,
        encounter_id: journey.encounter_id,
        name: patientName(patient),
        mrn: patient.mrn,
        age: ageFrom(patient.birth_date),
        sex: patient.sex || "",
        last_call_at: step.last_call_at,
        started_at: step.started_at,
        recall_count: Number(step.recall_count) || 0,
        done_today: done.map((s) => ({ label: s.label, at: s.completed_at, by: s.staff_name || "" })),
        // Reason for visit and urgency only for roles that may read the record.
        reason: ticket?.chief_complaint || "",
        urgency: clinical ? journey.priority_level : null,
      };
    }

    const nextRows = free.slice(0, 3);
    const names = nextRows.length
      ? Object.fromEntries(asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: nextRows.map((r) => r.journey.patient_id) } }, { limit: 3 })).map((p) => [p.id, p]))
      : {};

    return {
      settings,
      room: { id: mine.id, name: mine.name, floor: mine.floor || "", status: mine.status, auto_call: !!mine.auto_call, services: room.service_types.map((t) => SERVICE_TYPES[t].label) },
      current,
      waiting: free.length,
      next: nextRows.map((r) => ({
        step_id: r.step.id,
        ticket_number: r.journey.ticket_number,
        name: patientName(names[r.journey.patient_id]),
        service: r.step.label,
        waited: r.waited,
        overdue: r.overdue,
        stepped_out: !!r.journey.stepped_out,
      })),
      transfer_to: current ? points.filter((p) => p.id !== mine.id && isWorking(p) && inBranch(staff, p) && delivers(p, { service_type: current.service_type, clinic_id: "", modality: "" })).map((p) => ({ id: p.id, name: p.name })) : [],
    };
  });

export const openRoom = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ pointId: z.string().min(1).max(60) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "flow.room" });
    if (await roomOf(db, staff)) throw new AccessError("Close the room you are in first.", "ALREADY_OPEN", 400);
    const point = await db.ServicePoint.get(data.pointId).catch(() => null);
    if (!point || point.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ServicePoint", data.pointId);
    if (!inBranch(staff, point)) throw new AccessError("You are not assigned to that branch.", "BRANCH_DENIED");
    const types = allowedTypes(actor.permissions, point);
    if (!types.length) throw new AccessError("Your role does not deliver any service in this room.", "ROLE_DENIED");

    const taken = await db.ServicePoint.updateMany({ id: point.id, current_staff_id: "" }, { $set: { current_staff_id: staff.user_id, current_staff_name: staff.full_name, current_types: types, status: "open" } });
    if (!taken.updated) throw new AccessError("Someone else is already using this room.", "ROOM_TAKEN", 409);
    const session = await db.ServicePointSession.create({
      tenant_id: staff.tenant_id,
      branch_id: point.branch_id || "",
      point_id: point.id,
      point_name: point.name,
      staff_user_id: staff.user_id,
      staff_name: staff.full_name,
      session_date: today(),
      started_at: nowIso(),
      ended_at: "",
      pauses: [],
    });
    await db.ServicePoint.update(point.id, { session_id: session.id });
    await writeAudit(db, staff, { action: "update", resourceType: "ServicePoint", resourceId: point.id, purpose: "patient flow", detail: `${point.name} opened` });
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const setRoomPaused = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ paused: z.boolean() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    if (point.current_step_id) throw new AccessError("Finish with the current patient first.", "BUSY", 400);
    const moved = await db.ServicePoint.updateMany(
      { id: point.id, current_step_id: "", status: data.paused ? "open" : "paused" },
      { $set: { status: data.paused ? "paused" : "open" } },
    );
    if (moved.updated && point.session_id) {
      const session = await db.ServicePointSession.get(point.session_id);
      const pauses = [...(session.pauses || [])];
      if (data.paused) pauses.push({ from: nowIso(), to: "" });
      else if (pauses.length) pauses[pauses.length - 1] = { ...pauses[pauses.length - 1], to: nowIso() };
      await db.ServicePointSession.update(session.id, { pauses });
    }
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const closeRoom = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    await closePoint(db, staff, point);
    return { ok: true };
  });

export const callNextPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    if (point.status === "paused") throw new AccessError("Resume the room before calling.", "PAUSED", 400);
    if (point.current_step_id) throw new AccessError("Finish with the current patient first.", "BUSY", 400);
    const step = await claimNext(db, staff, point);
    if (step) await refreshFlow(db, staff.tenant_id);
    return { called: !!step };
  });

export const pickPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ stepId: z.string().min(1).max(60), reason: z.string().trim().min(5).max(200) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    const step = await db.JourneyStep.get(data.stepId).catch(() => null);
    if (!step || step.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "JourneyStep", data.stepId);
    if (!delivers(point, step)) throw new AccessError("This room does not deliver that service.", "WRONG_ROOM", 400);
    const journey = await db.VisitJourney.get(step.journey_id);
    if (!(await claimStep(db, staff, { journey, step, point, manual: true, reason: data.reason }))) {
      throw new AccessError("That patient is no longer waiting, or your room is not free.", "TAKEN", 409);
    }
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const recallPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    const { step, journey } = await currentPatient(db, staff, point);
    const setting = await flowSetting(db, staff.tenant_id);
    const recalls = Number(step.recall_count) || 0;
    if (step.state !== "called") throw new AccessError("The patient is already with you.", "BAD_STATE", 400);
    if (recalls >= setting.max_recalls) throw new AccessError("All recalls are used. Mark a no-show.", "NO_RECALLS", 400);
    await db.JourneyStep.update(step.id, { recall_count: recalls + 1, last_call_at: nowIso() });
    await logCall(db, staff, journey, step, "recall", { point });
    await db.FlowNotice.create(notice(journey, "patient", "recalled", `Second call: please go to ${point.name}${point.floor ? `, ${point.floor}` : ""} now.`));
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const noShowPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    const { step, journey } = await currentPatient(db, staff, point);
    const setting = await flowSetting(db, staff.tenant_id);
    if (step.state !== "called") throw new AccessError("The patient is already with you.", "BAD_STATE", 400);
    if (minutesBetween(step.last_call_at, nowIso()) < setting.arrival_minutes) {
      throw new AccessError(`Give the patient ${setting.arrival_minutes} minutes to arrive, or recall them.`, "TOO_SOON", 400);
    }
    await markNoShow(db, staff, journey, step);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const startPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ scanned: z.string().trim().max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    const { step, journey } = await currentPatient(db, staff, point);
    // A desk scanner types the link in the ticket's QR code; staff may type the number.
    const matches = data.scanned.endsWith(`/j/${journey.link_token}`) || data.scanned.toUpperCase() === journey.ticket_number.toUpperCase();
    if (data.scanned && !matches) throw new AccessError(`That is a different ticket. You called ${journey.ticket_number}.`, "WRONG_TICKET", 400);
    const now = nowIso();
    const moved = await db.JourneyStep.updateMany({ id: step.id, state: "called" }, { $set: { state: "in_service", started_at: now } });
    if (!moved.updated) throw new AccessError("The patient is already with you.", "BAD_STATE", 400);
    if (step.key === "consult" && journey.queue_ticket_id) await db.QueueTicket.update(journey.queue_ticket_id, { status: "in_consultation", started_at: now });
    if (["consultation", "review"].includes(step.service_type)) {
      await db.Encounter.update(journey.encounter_id, {
        status: "in_consultation",
        ...(step.service_type === "consultation" ? { clinician_id: staff.user_id, clinician_name: staff.full_name } : {}),
      });
    }
    await stepAudit(db, staff, journey, step, `${step.label} started at ${point.name}`);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

// A step backed by a clinical record finishes when that record is saved, so a
// patient can never be sent on with work recorded nowhere.
function unfinished(facts, step) {
  const any = (rows, statuses) => rows.some((o) => statuses.includes(o.status));
  switch (step.service_type) {
    case "triage":
      return facts.ticket?.status === "waiting_triage" ? "Save the triage assessment first. The step then completes by itself." : "";
    case "sample_collection":
      return any(facts.labs, ["ordered", "rejected"]) ? "Record the samples as collected in Laboratory first." : "";
    case "imaging":
      return facts.imaging.some((o) => o.modality === step.modality && ["requested", "protocolled", "scheduled", "arrived", "in_progress"].includes(o.status)) ? "Attach the images, or mark the study not performed, first." : "";
    case "pharmacy":
      return any(facts.drugs, ["active"]) ? "Dispense, or stop, the open prescriptions first." : "";
    case "payment":
      return facts.invoices.some((i) => ["open", "part_paid"].includes(i.status) && Number(i.balance_kobo) > 0) ? "Record the payment first. The step then completes by itself." : "";
    default:
      return "";
  }
}

export const completePatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, point } = await requireRoom(db, context);
    const { step, journey } = await currentPatient(db, staff, point);
    if (step.state !== "in_service") throw new AccessError("Start the patient before completing.", "BAD_STATE", 400);
    const facts = await loadFacts(db, journey);
    const missing = unfinished(facts, step);
    if (missing) throw new AccessError(missing, "WORK_OUTSTANDING", 400);

    const now = nowIso();
    const done = await db.JourneyStep.updateMany({ id: step.id, state: "in_service" }, { $set: { state: "completed", completed_at: now } });
    if (done.updated) {
      await releaseRoom(db, journey.id, step);
      if (step.key === "consult" && journey.queue_ticket_id) await db.QueueTicket.update(journey.queue_ticket_id, { status: "done", done_at: now, outcome: "completed" });
      if (["consultation", "review"].includes(step.service_type)) {
        const pending =
          facts.labs.some((o) => !["released", "cancelled"].includes(o.status)) ||
          facts.imaging.some((o) => !["released", "cancelled", "not_performed"].includes(o.status));
        await db.Encounter.update(journey.encounter_id, pending ? { status: "awaiting_results" } : { status: "completed", ended_at: now });
      }
      await stepAudit(db, staff, journey, step, `${step.label} completed at ${point.name}`);
    }
    await flowChanged(db, staff.tenant_id, journey.patient_id);
    return { ok: true };
  });

// Used by the room (current patient) and by reception (a waiting patient).
export const transferPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ stepId: z.string().min(1).max(60), pointId: z.string().min(1).max(60), reason: z.string().trim().min(5).max(200), fromRoom: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: data.fromRoom ? "flow.room" : "flow.board" });
    const [step, target] = await Promise.all([
      db.JourneyStep.get(data.stepId).catch(() => null),
      db.ServicePoint.get(data.pointId).catch(() => null),
    ]);
    if (!step || step.tenant_id !== staff.tenant_id || !inBranch(staff, step)) await denyForeign(db, staff, "JourneyStep", data.stepId);
    if (!target || target.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ServicePoint", data.pointId);
    if (data.fromRoom && (await roomOf(db, staff))?.current_step_id !== step.id) throw new AccessError("This patient is not in your room.", "BAD_STATE", 400);
    if (TERMINAL.has(step.state) || (!data.fromRoom && step.state === "in_service")) throw new AccessError("Only a waiting or called patient can be moved.", "BAD_STATE", 400);
    if (!delivers(target, step)) throw new AccessError(`${target.name} does not deliver ${step.label}.`, "WRONG_ROOM", 400);

    const journey = await db.VisitJourney.get(step.journey_id);
    if (LIVE.has(step.state)) await returnToQueue(db, journey, step, { assigned_point_id: target.id });
    else await db.JourneyStep.update(step.id, { assigned_point_id: target.id });
    await logCall(db, staff, journey, step, "transfer", { point: target, reason: data.reason });
    await stepAudit(db, staff, journey, step, `${step.label} moved to ${target.name}. Reason: ${data.reason}`);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });
