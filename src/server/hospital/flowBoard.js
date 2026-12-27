import "server-only";
// The journey board (reception) and the nurse-in-charge view.
//
// Reception's projection is built from scratch, field by field: step type,
// state, room, waits and blockers. No diagnosis, test name, note, result or
// urgency is ever put into the response.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, denyForeign, loadPatient, writeAudit } from "@/server/hospital/access";
import { patientName } from "@/lib/hospital/format";
import { LIVE, SERVICE_TYPES, TERMINAL, URGENCY, delivers, isWorking, minutesBetween, scoreStep } from "@/lib/hospital/flowCore";
import { endJourney, flowChanged, flowSetting, journeyTemplates, viewDay, logCall, refreshFlow, refreshIfStale, startJourney, syncJourney, today } from "@/server/hospital/flow";

const nowIso = () => new Date().toISOString();
const inBranch = (staff, row) => !staff.branchIds || !row.branch_id || staff.branchIds.includes(row.branch_id);
const reasonText = z.string().trim().min(5).max(200);
const recordId = z.string().min(1).max(60);

// A board refreshes itself many times an hour. One view is one audit entry per
// person every 15 minutes, not one per refresh.
const lastView = new Map();
async function auditView(db, staff, view, count) {
  const key = `${staff.tenant_id}:${staff.user_id}:${view}`;
  if (Date.now() - (lastView.get(key) || 0) < 15 * 60_000) return;
  lastView.set(key, Date.now());
  await writeAudit(db, staff, { action: "read", resourceType: "VisitJourney", purpose: "patient flow", detail: `${view} opened: ${count} journey(s)` });
}

async function namesFor(db, tenantId, journeys) {
  const ids = [...new Set(journeys.map((j) => j.patient_id))];
  if (!ids.length) return {};
  const rows = asList(await db.Patient.filter({ tenant_id: tenantId, id: { $in: ids } }, { limit: 1000 }));
  return Object.fromEntries(rows.map((p) => [p.id, { name: patientName(p), mrn: p.mrn }]));
}

async function loadJourney(db, staff, id) {
  const journey = await db.VisitJourney.get(id).catch(() => null);
  if (!journey || journey.tenant_id !== staff.tenant_id || !inBranch(staff, journey)) await denyForeign(db, staff, "VisitJourney", id);
  if (journey.status !== "active") throw new AccessError("This visit has already ended.", "BAD_STATE", 400);
  return journey;
}

async function loadStep(db, staff, id) {
  const step = await db.JourneyStep.get(id).catch(() => null);
  if (!step || step.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "JourneyStep", id);
  return { step, journey: await loadJourney(db, staff, step.journey_id) };
}

const flowAudit = (db, staff, journey, detail) =>
  writeAudit(db, staff, { action: "update", resourceType: "VisitJourney", resourceId: journey.id, patientId: journey.patient_id, purpose: "patient flow", detail: `${journey.ticket_number}: ${detail}` });

const openAlerts = async (db, staff, audience) =>
  asList(
    await db.FlowNotice.filter({ tenant_id: staff.tenant_id, journey_date: today(), audience, status: "open" }, { sort: "-at", limit: 50 }),
  )
    .filter((n) => inBranch(staff, n))
    .map((n) => ({ id: n.id, kind: n.kind, text: n.text, at: n.at }));

export const getJourneyBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board", live: true });
    await refreshIfStale(db, staff.tenant_id);
    const [{ journeys, steps, points }, alerts, templates] = await Promise.all([
      viewDay(db, staff.tenant_id),
      openAlerts(db, staff, "reception"),
      journeyTemplates(db, staff.tenant_id),
    ]);
    const visible = journeys.filter((j) => inBranch(staff, j));
    const names = await namesFor(db, staff.tenant_id, visible);
    await auditView(db, staff, "Journey board", visible.length);
    const now = nowIso();

    return {
      alerts,
      templates: templates.filter((t) => t.is_active !== false).map((t) => ({ key: t.key, name: t.name, needs_clinic: t.needs_clinic !== false })),
      rows: visible.map((j) => ({
        id: j.id,
        ticket_number: j.ticket_number,
        name: names[j.patient_id]?.name || "Unknown patient",
        mrn: names[j.patient_id]?.mrn || "",
        status: j.status,
        arrived_at: j.arrived_at,
        est_low: j.est_low ?? null,
        est_high: j.est_high ?? null,
        stepped_out: !!j.stepped_out,
        priority_flags: (j.priority_flags || []),
        steps: steps
          .filter((s) => s.journey_id === j.id && s.state !== "cancelled")
          .map((s) => ({
            id: s.id,
            service_type: s.service_type,
            label: SERVICE_TYPES[s.service_type].label,
            state: s.state,
            reason: s.blocked_reason || "",
            on_hold: !!s.hold_code && s.state === "blocked",
            position: s.state === "ready" ? (s.position ?? null) : null,
            waited: s.state === "ready" ? minutesBetween(s.queued_at, now) : null,
            over_target: s.state === "ready" && minutesBetween(s.queued_at, now) > (s.target_minutes ?? 9999),
            room: LIVE.has(s.state) ? s.service_point_name : points.find((p) => p.id === s.assigned_point_id)?.name || "",
            rooms: TERMINAL.has(s.state) || s.state === "in_service" ? [] : points.filter((p) => isWorking(p) && delivers(p, s)).map((p) => ({ id: p.id, name: p.name })),
          })),
      })),
    };
  });

export const getChargeBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.supervise", live: true });
    await refreshIfStale(db, staff.tenant_id);
    const [{ journeys, steps, points }, alerts, setting] = await Promise.all([
      viewDay(db, staff.tenant_id),
      openAlerts(db, staff, "nurse"),
      flowSetting(db, staff.tenant_id),
    ]);
    const active = journeys.filter((j) => j.status === "active" && inBranch(staff, j));
    const names = await namesFor(db, staff.tenant_id, active);
    await auditView(db, staff, "Nurse in charge view", active.length);
    const now = nowIso();
    // How long observations stay current while a patient waits.
    const recheck = { 1: 10, 2: 15, 3: 60, 4: 240, 5: 240 };

    const rows = active.map((j) => {
      const mine = steps.filter((s) => s.journey_id === j.id);
      const waiting = mine.filter((s) => s.state === "ready").map((s) => ({ s, ...scoreStep({ journey: j, step: s, setting, now }) })).sort((a, b) => b.overTarget - a.overTarget)[0];
      const live = mine.find((s) => LIVE.has(s.state));
      const blocked = mine.find((s) => s.state === "blocked");
      const flags = [];
      if (Number(j.early_warning_score) >= 5) flags.push(`Early-warning score ${j.early_warning_score}`);
      if (Number.isFinite(j.previous_warning_score) && j.early_warning_score > j.previous_warning_score) flags.push(`Score rose from ${j.previous_warning_score} to ${j.early_warning_score}`);
      if (!live && j.triaged_at && minutesBetween(j.triaged_at, now) > (recheck[j.priority_level] || 240)) flags.push(`Observations ${minutesBetween(j.triaged_at, now)} min old`);
      return {
        id: j.id,
        ticket_number: j.ticket_number,
        name: names[j.patient_id]?.name || "Unknown patient",
        mrn: names[j.patient_id]?.mrn || "",
        level: Number(j.priority_level) || 4,
        level_label: URGENCY[Number(j.priority_level) || 4].label,
        triaged: !!j.triage_id,
        now: live ? `${live.label}${live.service_point_name ? `, ${live.service_point_name}` : ""}` : waiting ? `Waiting: ${waiting.s.label}` : blocked?.blocked_reason || "Between steps",
        waited: waiting ? waiting.waited : null,
        over_target: waiting ? waiting.overTarget : null,
        overdue: !!waiting?.overdue,
        flags,
      };
    });
    rows.sort((a, b) => a.level - b.level || (b.over_target ?? -999) - (a.over_target ?? -999));
    const idle = points.filter((p) => p.status === "open" && inBranch(staff, p) && steps.some((s) => s.state === "ready" && delivers(p, s)));
    return { rows, alerts, idle_rooms: idle.map((p) => p.name) };
  });

export const setPriority = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ journeyId: recordId, level: z.number().int().min(1).max(5), reason: reasonText }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.supervise" });
    const journey = await loadJourney(db, staff, data.journeyId);
    const label = URGENCY[data.level].label.toLowerCase();
    if (journey.queue_ticket_id) await db.QueueTicket.update(journey.queue_ticket_id, { priority_level: data.level, priority_label: label });
    await db.VisitJourney.update(journey.id, { priority_level: data.level });
    await logCall(db, staff, journey, null, "priority_change", { reason: `${label}: ${data.reason}` });
    await flowAudit(db, staff, journey, `urgency changed from ${URGENCY[journey.priority_level || 4].label.toLowerCase()} to ${label}. Reason: ${data.reason}`);
    await flowChanged(db, staff.tenant_id, journey.patient_id);
    return { ok: true };
  });

export const setPriorityFlags = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ journeyId: recordId, flags: z.array(z.enum(["pregnant", "disability", "staff"])).max(3) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board" });
    const journey = await loadJourney(db, staff, data.journeyId);
    await db.VisitJourney.update(journey.id, { priority_flags: data.flags });
    await flowAudit(db, staff, journey, `priority groups set to ${data.flags.join(", ") || "none"}`);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const holdStep = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ stepId: recordId, until: z.string().max(40).optional(), release: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board" });
    const { step, journey } = await loadStep(db, staff, data.stepId);
    if (LIVE.has(step.state) || TERMINAL.has(step.state)) throw new AccessError("Only a waiting step can be held.", "BAD_STATE", 400);
    const until = data.until ? new Date(data.until) : null;
    if (!data.release && (!until || Number.isNaN(until.getTime()) || until <= new Date())) throw new AccessError("Choose a time later today.", "BAD_TIME", 400);
    await db.JourneyStep.update(step.id, data.release ? { hold_code: "", hold_until: "" } : { hold_code: "fasting", hold_until: until.toISOString() });
    await flowAudit(db, staff, journey, data.release ? `${step.label} hold removed` : `${step.label} held for fasting until ${until.toISOString()}`);
    await syncJourney(db, journey);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const skipStep = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ stepId: recordId, reason: reasonText }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board" });
    const { step, journey } = await loadStep(db, staff, data.stepId);
    // Skipping one of these would leave a doctor's order or a payment undone.
    if (["triage", "consultation", "review", "payment"].includes(step.service_type)) {
      throw new AccessError(`${step.label} cannot be skipped from the board. Finish it, or mark that the patient has left.`, "NOT_SKIPPABLE", 400);
    }
    const done = await db.JourneyStep.updateMany(
      { id: step.id, state: { $in: ["planned", "blocked", "ready"] } },
      { $set: { state: "skipped", skip_reason: data.reason, completed_at: nowIso() } },
    );
    if (!done.updated) throw new AccessError("Only a waiting step can be skipped.", "BAD_STATE", 400);
    await logCall(db, staff, journey, step, "skip", { reason: data.reason });
    await flowAudit(db, staff, journey, `${step.label} skipped. Reason: ${data.reason}`);
    await flowChanged(db, staff.tenant_id, journey.patient_id);
    return { ok: true };
  });

// Treatment rooms (dressings, injections) have no order record to follow yet,
// so reception or a nurse adds the step by hand.
export const addProcedure = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ journeyId: recordId }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board" });
    const journey = await loadJourney(db, staff, data.journeyId);
    const mine = asList(await db.JourneyStep.filter({ tenant_id: staff.tenant_id, journey_id: journey.id, service_type: "procedure" }, { limit: 20 }));
    if (mine.some((s) => !TERMINAL.has(s.state))) throw new AccessError("A procedure is already waiting.", "EXISTS", 400);
    await db.JourneyStep.create({
      tenant_id: staff.tenant_id,
      branch_id: journey.branch_id || "",
      journey_id: journey.id,
      journey_date: journey.journey_date,
      patient_id: journey.patient_id,
      key: `extra_procedure_${mine.length + 1}`,
      service_type: "procedure",
      label: SERVICE_TYPES.procedure.label,
      sequence: 60,
      depends_on: [],
      state: "ready",
      target_minutes: SERVICE_TYPES.procedure.target,
      ready_at: nowIso(),
      queued_at: nowIso(),
    });
    await flowAudit(db, staff, journey, "procedure step added");
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const markLeft = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ journeyId: recordId, reason: reasonText }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.board" });
    const journey = await loadJourney(db, staff, data.journeyId);
    const steps = asList(await db.JourneyStep.filter({ tenant_id: staff.tenant_id, journey_id: journey.id }, { limit: 60 }));
    if (steps.some((s) => s.state === "in_service")) throw new AccessError("This patient is in a room now.", "BAD_STATE", 400);
    const ticket = journey.queue_ticket_id ? await db.QueueTicket.get(journey.queue_ticket_id) : null;
    if (ticket && ticket.status !== "done") {
      await db.QueueTicket.update(ticket.id, { status: "left_unseen", outcome: "left_unseen", done_at: nowIso() });
      await db.Encounter.update(journey.encounter_id, { status: "cancelled", ended_at: nowIso() });
    }
    await endJourney(db, journey, steps, data.reason);
    await logCall(db, staff, journey, null, "left", { reason: data.reason });
    await flowAudit(db, staff, journey, `patient left. Reason: ${data.reason}`);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

export const acknowledgeAlert = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ noticeId: recordId, audience: z.enum(["reception", "nurse"]) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: data.audience === "nurse" ? "flow.supervise" : "flow.board" });
    await db.FlowNotice.updateMany(
      { id: data.noticeId, tenant_id: staff.tenant_id, audience: data.audience, status: "open" },
      { $set: { status: "acknowledged", acknowledged_by_name: staff.full_name, acknowledged_at: nowIso() } },
    );
    return { ok: true };
  });

export const getTicketSlip = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ journeyId: recordId }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "flow.board" });
    const journey = await loadJourney(db, staff, data.journeyId);
    await writeAudit(db, staff, { action: "print", resourceType: "VisitJourney", resourceId: journey.id, patientId: journey.patient_id, purpose: "patient flow", detail: `Ticket ${journey.ticket_number} printed` });
    return { facility: tenant.name, ticket_number: journey.ticket_number, arrived_at: journey.arrived_at, path: `/j/${journey.link_token}` };
  });

// Lab-only and other visits that go through no clinic, so no triage ticket.
export const startDirectVisit = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: recordId, templateKey: z.string().min(1).max(40) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "appointment.checkin" });
    const template = (await journeyTemplates(db, staff.tenant_id)).find((t) => t.key === data.templateKey);
    if (!template || template.needs_clinic !== false) throw new AccessError("Choose a clinic for this kind of visit.", "BAD_REQUEST", 400);
    const { patient } = await loadPatient(db, staff, data.patientId);
    const scope = { tenant_id: staff.tenant_id, journey_date: today() };
    const open = asList(await db.VisitJourney.filter({ ...scope, patient_id: patient.id, status: "active", template_key: template.key }, { limit: 1 }))[0];
    if (open) return { existing: true, ticket_number: open.ticket_number, journey_id: open.id };

    const encounter = await db.Encounter.create({
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || staff.branchIds?.[0] || "",
      patient_id: patient.id,
      encounter_number: `DIR-${Date.now().toString(36).toUpperCase()}`,
      type: "opd",
      department: template.name,
      clinician_id: "",
      clinician_name: "",
      status: "waiting",
      triage: "routine",
      started_at: nowIso(),
    });
    const issued = await db.VisitJourney.count({ ...scope, template_key: template.key });
    const journey = await startJourney(db, staff, { patient, encounter, templateKey: template.key, ticketNumber: `W-${String(issued + 1).padStart(3, "0")}` });
    await writeAudit(db, staff, { action: "create", resourceType: "VisitJourney", resourceId: journey.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "check-in", detail: `${journey.ticket_number} issued: ${template.name}` });
    return { existing: false, ticket_number: journey.ticket_number, journey_id: journey.id };
  });
