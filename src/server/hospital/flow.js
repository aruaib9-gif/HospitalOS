import "server-only";
// Patient flow: reading and writing. Every state change of a visit journey goes
// through this file; the decisions themselves live in flowCore.js.
//
// The lock. "Call next" must never give one patient to two rooms, nor two
// patients to one room. Each claim is a conditional write the database applies
// to one record at a time: "set the room on this patient only if no room is
// set". The first write wins, every other caller sees zero rows changed and
// moves on to the next patient.
import { AccessError, asList, writeAudit } from "@/server/hospital/access";
import { cached, forget } from "@/server/hospital/cache";
import { resolveEntitlement } from "@/lib/hospital/entitlement";
import { ageFrom } from "@/lib/hospital/format";
import {
  DEFAULT_SETTING,
  LIVE,
  SERVICE_TYPES,
  TEMPLATE_LIBRARY,
  TERMINAL,
  buildStats,
  deriveSteps,
  eligible,
  estimateAll,
  minutesBetween,
  nextVisitText,
  patientView,
  publicLabel,
  rangeText,
  rankSteps,
  targetFor,
} from "@/lib/hospital/flowCore";
import { sendVisitNews } from "@/server/portal/message";

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
const nowIso = () => new Date().toISOString();
const changed = (result) => Number(result?.updated ?? result?.modified_count ?? 0) > 0;
const SYSTEM = (tenantId) => ({ tenant_id: tenantId, user_id: "", full_name: "Patient flow", staff_role: "system" });

export const newToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
};

// ---------------------------------------------------------------------------
// Settings and templates
// ---------------------------------------------------------------------------

// Read several times per queue event and changed rarely, so held briefly. Every
// lock is decided by a conditional write, never by one of these copies.
export async function saveSetting(db, setting, patch) {
  await db.FlowSetting.update(setting.id, patch);
  forget(`setting:${setting.tenant_id}`);
}

export const flowSetting = (db, tenantId) =>
  cached(`setting:${tenantId}`, 10, async () => {
    const rows = asList(await db.FlowSetting.filter({ tenant_id: tenantId }, { sort: "created_date", limit: 1 }));
    if (rows[0]) return { ...DEFAULT_SETTING, ...rows[0] };
    // Without the billing module there is no cashier to clear a payment block.
    const { modules } = await resolveEntitlement(db, await db.Tenant.get(tenantId));
    const payment_mode = modules.includes("billing") ? "before" : "none";
    return db.FlowSetting.create({ ...DEFAULT_SETTING, payment_mode, tenant_id: tenantId, stats: {}, stats_at: "", refreshed_at: "" });
  });

export const journeyTemplates = (db, tenantId) =>
  cached(`templates:${tenantId}`, 300, async () => {
    const rows = asList(await db.JourneyTemplate.filter({ tenant_id: tenantId }, { sort: "sort_order", limit: 50 }));
    if (rows.length) return rows;
    return asList(
      await db.JourneyTemplate.bulkCreate(
        TEMPLATE_LIBRARY.map((t, i) => ({ ...t, tenant_id: tenantId, is_active: true, sort_order: (i + 1) * 10 })),
      ),
    );
  });

// ---------------------------------------------------------------------------
// Notices: what a patient was told on their ticket page, and staff alerts
// ---------------------------------------------------------------------------

export const notice = (journey, audience, kind, text) => ({
  tenant_id: journey.tenant_id,
  branch_id: journey.branch_id || "",
  journey_date: journey.journey_date,
  journey_id: journey.id,
  patient_id: journey.patient_id,
  clinic_id: journey.clinic_id || "",
  ticket_number: journey.ticket_number,
  audience,
  kind,
  text,
  channel: audience === "patient" ? "ticket_page" : "in_app",
  status: audience === "patient" ? "posted" : "open",
  at: nowIso(),
});

async function saveNotices(db, rows) {
  if (!rows.length) return;
  await db.FlowNotice.bulkCreate(rows);
  sendVisitNews(db, rows);
}

export const logCall = (db, staff, journey, stepRow, kind, { point, reason } = {}) =>
  db.QueueCall.create({
    tenant_id: journey.tenant_id,
    journey_date: journey.journey_date,
    journey_id: journey.id,
    step_id: stepRow?.id || "",
    ticket_number: journey.ticket_number,
    kind,
    point_id: point?.id || stepRow?.service_point_id || "",
    point_name: point?.name || stepRow?.service_point_name || "",
    staff_id: staff.user_id || "",
    staff_name: staff.full_name || "",
    reason: reason || "",
    at: nowIso(),
  });

// ---------------------------------------------------------------------------
// Starting a journey
// ---------------------------------------------------------------------------

export async function startJourney(db, staff, { patient, encounter, ticket, clinic, appointment, templateKey, ticketNumber }) {
  const templates = await journeyTemplates(db, staff.tenant_id);
  const key =
    templateKey ||
    (/ante\s?natal|\banc\b/i.test(clinic?.name || "") ? "antenatal" : ["hmo", "nhia"].includes(patient.payer_type) ? "returning_hmo" : "new_opd");
  const template = templates.find((t) => t.key === key) || templates[0];
  const day = today();
  const journey = await db.VisitJourney.create({
    tenant_id: staff.tenant_id,
    branch_id: encounter.branch_id || "",
    journey_date: day,
    patient_id: patient.id,
    encounter_id: encounter.id,
    queue_ticket_id: ticket?.id || "",
    appointment_id: appointment?.id || "",
    ticket_number: ticket?.ticket_number || ticketNumber,
    template_key: template.key,
    template_name: template.name,
    clinic_id: clinic?.id || "",
    clinic_name: clinic?.name || "",
    status: "active",
    priority_level: 4,
    early_warning_score: 0,
    age_years: ageFrom(patient.birth_date),
    priority_flags: template.key === "antenatal" ? ["pregnant"] : [],
    appointment_at: appointment?.scheduled_at || "",
    arrived_at: nowIso(),
    preferred_staff_id: appointment?.clinician_id || "",
    active_step_id: "",
    link_token: newToken(),
    link_expires_at: new Date(`${day}T23:59:59+01:00`).toISOString(),
  });
  await syncJourney(db, journey, { template: template.steps, isNew: true });
  await refreshFlow(db, staff.tenant_id);
  return journey;
}

// ---------------------------------------------------------------------------
// Bringing a journey in line with the clinical modules
// ---------------------------------------------------------------------------

export async function loadFacts(db, journey) {
  const scope = { tenant_id: journey.tenant_id, encounter_id: journey.encounter_id };
  const [ticket, labs, imaging, drugs] = await Promise.all([
    journey.queue_ticket_id ? db.QueueTicket.get(journey.queue_ticket_id) : null,
    db.LabOrder.filter(scope, { limit: 100 }),
    db.ImagingOrder.filter(scope, { limit: 50 }),
    db.DrugOrder.filter(scope, { limit: 100 }),
  ]);
  const facts = { ticket, labs: asList(labs), imaging: asList(imaging), drugs: asList(drugs), invoices: [] };
  const ids = [...new Set([...facts.labs, ...facts.imaging, ...facts.drugs].map((o) => o.invoice_id).filter(Boolean))];
  if (ids.length) {
    facts.invoices = asList(await db.Invoice.filter({ tenant_id: journey.tenant_id, id: { $in: ids } }, { limit: 50 }));
  }
  return facts;
}

const stepsOf = async (db, journey) =>
  asList(await db.JourneyStep.filter({ tenant_id: journey.tenant_id, journey_id: journey.id }, { sort: "created_date", limit: 60 }));

// Two events for one patient can arrive together and both add the same step.
// The earliest copy is kept.
async function dropDuplicates(db, journey) {
  const seen = new Set();
  const kept = [];
  for (const s of await stepsOf(db, journey)) {
    if (seen.has(s.key)) await db.JourneyStep.delete(s.id);
    else {
      seen.add(s.key);
      kept.push(s);
    }
  }
  return kept;
}

export async function releaseRoom(db, journeyId, stepRow) {
  await db.VisitJourney.updateMany({ id: journeyId, active_step_id: stepRow.id }, { $set: { active_step_id: "", claimed_at: "" } });
  if (stepRow.service_point_id) {
    await db.ServicePoint.updateMany({ id: stepRow.service_point_id, current_step_id: stepRow.id }, { $set: { current_step_id: "", status: "open" } });
  }
}

export async function syncJourney(db, journey, { template, isNew = false } = {}) {
  if (["left", "cancelled"].includes(journey.status)) return;
  const setting = await flowSetting(db, journey.tenant_id);
  const [facts, existing] = await Promise.all([loadFacts(db, journey), isNew ? [] : stepsOf(db, journey)]);

  if (facts.ticket?.status === "left_unseen") {
    await endJourney(db, journey, existing, facts.ticket.outcome || "Left without being seen");
    return;
  }

  const journeyPatch = {};
  if (facts.ticket) {
    const level = Number(facts.ticket.priority_level) || 4;
    if (level !== journey.priority_level) journeyPatch.priority_level = level;
    if (facts.ticket.triage_id && facts.ticket.triage_id !== journey.triage_id) {
      const triage = await db.TriageAssessment.get(facts.ticket.triage_id);
      Object.assign(journeyPatch, {
        triage_id: triage.id,
        triaged_at: triage.captured_at || triage.triaged_at,
        early_warning_score: Number(triage.early_warning_score) || 0,
        previous_warning_score: journey.triage_id ? Number(journey.early_warning_score) || 0 : null,
      });
    }
  }
  Object.assign(journey, journeyPatch);

  const steps = template || (await journeyTemplates(db, journey.tenant_id)).find((t) => t.key === journey.template_key)?.steps || [];
  const now = nowIso();
  const changes = deriveSteps({ journey, template: steps, existing, facts, setting, now });

  const creates = changes.filter((c) => c.create);
  if (creates.length) {
    await db.JourneyStep.bulkCreate(
      creates.map((c) => ({
        tenant_id: journey.tenant_id,
        branch_id: journey.branch_id || "",
        journey_id: journey.id,
        journey_date: journey.journey_date,
        patient_id: journey.patient_id,
        key: c.key,
        target_minutes: targetFor(c.create.service_type, journey.priority_level),
        ...c.create,
      })),
    );
  }
  for (const c of changes.filter((x) => x.patch)) {
    if (c.to !== c.from) {
      // Only if nobody called or finished the step in the meantime.
      const applied = await db.JourneyStep.updateMany({ id: c.id, state: c.from }, { $set: c.patch });
      if (changed(applied) && LIVE.has(c.from) && TERMINAL.has(c.to)) await releaseRoom(db, journey.id, c.current);
    } else await db.JourneyStep.updateMany({ id: c.id }, { $set: c.patch });
  }

  const notices = [];
  if (isNew) notices.push(notice(journey, "patient", "checked_in", `Ticket ${journey.ticket_number}: you are checked in.`));
  for (const c of changes) {
    const row = { ...(c.current || {}), ...(c.create || c.patch) };
    const label = publicLabel(row, journey, setting);
    if (c.from === "blocked" && c.to === "ready") {
      notices.push(notice(journey, "patient", row.service_type === "review" ? "results_ready" : "unblocked", row.service_type === "review" ? "Your results are ready. The doctor will see you again." : `${label}: you are now in the queue.`));
    } else if (c.to === "blocked" && c.from !== "blocked") {
      notices.push(notice(journey, "patient", "blocked", `${label}: ${row.blocked_reason}`));
    }
  }

  const after = creates.length ? await dropDuplicates(db, journey) : existing.map((s) => ({ ...s, ...(changes.find((c) => c.id === s.id)?.patch || {}) }));
  const finished = after.length > 0 && after.every((s) => TERMINAL.has(s.state));
  if (finished && journey.status === "active") {
    const upcoming = asList(
      await db.Appointment.filter(
        { tenant_id: journey.tenant_id, patient_id: journey.patient_id, status: { $in: ["booked", "confirmed"] }, scheduled_at: { $gt: now } },
        { sort: "scheduled_at", limit: 1 },
      ),
    )[0];
    Object.assign(journeyPatch, { status: "completed", completed_at: now, est_low: null, est_high: null, next_appointment_at: upcoming?.scheduled_at || "" });
    notices.push(notice(journey, "patient", "completed", `Your visit is complete.${nextVisitText(upcoming?.scheduled_at)}`));
  } else if (!finished && journey.status === "completed") {
    Object.assign(journeyPatch, { status: "active", completed_at: "" });
  }
  if (Object.keys(journeyPatch).length) await db.VisitJourney.update(journey.id, journeyPatch);
  await saveNotices(db, notices);
}

export async function endJourney(db, journey, steps, reason) {
  for (const s of steps) {
    if (TERMINAL.has(s.state)) continue;
    await db.JourneyStep.update(s.id, { state: "cancelled", completed_at: nowIso(), skip_reason: reason });
    if (LIVE.has(s.state)) await releaseRoom(db, journey.id, s);
  }
  await db.VisitJourney.update(journey.id, { status: "left", left_reason: reason, completed_at: nowIso(), active_step_id: "", est_low: null, est_high: null });
  await saveNotices(db, [notice(journey, "reception", "left_unseen", `${journey.ticket_number} left before finishing: ${reason}`)]);
}

// The one call the clinical, laboratory, imaging, pharmacy and billing code
// makes after it changes something. A queue problem must never undo or block
// clinical work that has already been saved, so failures are logged, not thrown.
export async function flowChanged(db, tenantId, patientId) {
  try {
    const journeys = asList(
      await db.VisitJourney.filter(
        { tenant_id: tenantId, patient_id: patientId, journey_date: today(), status: { $in: ["active", "completed"] } },
        { limit: 5 },
      ),
    );
    if (!journeys.length) return;
    for (const journey of journeys) await syncJourney(db, journey);
    await refreshFlow(db, tenantId);
  } catch (error) {
    console.error("patient flow update failed", error);
  }
}

// ---------------------------------------------------------------------------
// Refresh: recalls that ran out, late patients, estimates, screens and phones
// ---------------------------------------------------------------------------

const learned = async (db, tenantId, setting) => {
  if (setting.stats_at && minutesBetween(setting.stats_at, nowIso()) < 60) return setting;
  const since = new Date(Date.now() - 14 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  const rows = asList(
    await db.JourneyStep.filter({ tenant_id: tenantId, state: "completed", journey_date: { $gte: since }, started_at: { $gt: "" } }, { sort: "-completed_at", limit: 3000 }),
  );
  const patch = { stats: buildStats(rows), stats_at: nowIso() };
  await saveSetting(db, setting, patch);
  return { ...setting, ...patch };
};

const hashOf = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h.toString(36)}`;
};

export async function loadDay(db, tenantId) {
  const scope = { tenant_id: tenantId, journey_date: today() };
  const [journeys, steps, points] = await Promise.all([
    db.VisitJourney.filter(scope, { sort: "arrived_at", limit: 1000 }),
    db.JourneyStep.filter(scope, { sort: "sequence", limit: 5000 }),
    db.ServicePoint.filter({ tenant_id: tenantId, is_active: true }, { sort: "sort_order", limit: 100 }),
  ]);
  return { journeys: asList(journeys), steps: asList(steps), points: asList(points) };
}

// For screens. They reload at least 400 ms after an event, so a copy up to
// 300 ms old always includes it, and screens reloading together share reads.
export const viewDay = (db, tenantId) => cached(`day:${tenantId}`, 0.3, () => loadDay(db, tenantId));

export const publicCalls = ({ journeys, steps, points }) => {
  const journeyById = Object.fromEntries(journeys.map((j) => [j.id, j]));
  const pointById = Object.fromEntries(points.map((p) => [p.id, p]));
  return steps
    .filter((s) => LIVE.has(s.state) && pointById[s.service_point_id] && journeyById[s.journey_id])
    .sort((a, b) => String(b.last_call_at).localeCompare(String(a.last_call_at)))
    .slice(0, 40)
    .map((s) => ({
      ticket: journeyById[s.journey_id].ticket_number,
      room: pointById[s.service_point_id].name,
      floor: pointById[s.service_point_id].floor || "",
      point_id: s.service_point_id,
      at: s.last_call_at,
      calling: s.state === "called",
    }));
};

// Rooms set to call automatically take the next patient as soon as they are free.
async function autoCall(db, { steps, points }) {
  let called = false;
  for (const point of points) {
    if (!point.auto_call || point.status !== "open" || point.current_step_id || !point.current_staff_id) continue;
    if (!steps.some((s) => s.state === "ready" && eligible(point, s, points))) continue;
    const staff = { tenant_id: point.tenant_id, branch_id: point.branch_id, user_id: point.current_staff_id, full_name: point.current_staff_name };
    if (await claimNext(db, staff, point)) called = true;
  }
  return called;
}

export async function refreshFlow(db, tenantId) {
  const setting = await learned(db, tenantId, await flowSetting(db, tenantId));
  let day = await loadDay(db, tenantId);
  if (await autoCall(db, day)) day = await loadDay(db, tenantId);
  const { journeys, steps, points } = day;
  const now = nowIso();
  const journeyById = Object.fromEntries(journeys.map((j) => [j.id, j]));
  const notices = [];

  for (const s of steps) {
    // Two recalls and the arrival time have passed: back to the end of the queue.
    if (s.state === "called" && Number(s.recall_count) >= setting.max_recalls && minutesBetween(s.last_call_at, now) >= setting.arrival_minutes) {
      Object.assign(s, await markNoShow(db, SYSTEM(tenantId), journeyById[s.journey_id], s));
    }
  }
  // A claim that stopped halfway (the server was interrupted between writes).
  for (const j of journeys) {
    const held = j.active_step_id && steps.find((s) => s.id === j.active_step_id);
    if (j.active_step_id && !LIVE.has(held?.state) && minutesBetween(j.claimed_at, now) >= 1) {
      await db.VisitJourney.updateMany({ id: j.id, active_step_id: j.active_step_id }, { $set: { active_step_id: "", claimed_at: "" } });
      j.active_step_id = "";
    }
  }

  const { stepOut, journeyOut, overdue } = estimateAll({ steps, journeys, points, setting, now });
  const lateIds = new Set(overdue.map((r) => r.step.id));
  const stepPatches = [];
  for (const s of steps) {
    const est = stepOut[s.id];
    if (!est || TERMINAL.has(s.state)) continue;
    const patch = {};
    const set = (key, value) => {
      if ((s[key] ?? null) !== (value ?? null)) patch[key] = value ?? null;
    };
    set("position", est.position);
    set("est_low", est.range?.[0]);
    set("est_high", est.range?.[1]);
    if (s.state === "ready" && est.range && !s.predicted_high) {
      set("predicted_low", est.range[0]);
      set("predicted_high", est.range[1]);
    }
    const journey = journeyById[s.journey_id];
    if (est.position === 2 && !s.near_notified) {
      patch.near_notified = true;
      notices.push(notice(journey, "patient", "nearly_next", `Please be ready. You are second in line for: ${publicLabel(s, journey, setting)}.`));
    }
    if (lateIds.has(s.id) && !s.overdue_alerted) {
      patch.overdue_alerted = true;
      const row = overdue.find((r) => r.step.id === s.id);
      notices.push(notice(journey, "nurse", "overdue", `${journey.ticket_number} has waited ${row.waited} min for ${SERVICE_TYPES[s.service_type].label}, ${row.overTarget} min over target.`));
      notices.push(notice(journey, "reception", "overdue", `${journey.ticket_number} has waited ${row.waited} min for ${SERVICE_TYPES[s.service_type].label}.`));
    }
    if (Object.keys(patch).length) {
      Object.assign(s, patch);
      stepPatches.push({ id: s.id, ...patch });
    }
  }

  const journeyPatches = [];
  for (const j of journeys) {
    const patch = {};
    if (j.status === "active") {
      const range = journeyOut[j.id];
      if ((j.est_low ?? null) !== (range?.[0] ?? null)) patch.est_low = range?.[0] ?? null;
      if ((j.est_high ?? null) !== (range?.[1] ?? null)) patch.est_high = range?.[1] ?? null;
      if (range) {
        const mid = (range[0] + range[1]) / 2;
        if (j.notified_mid === null || j.notified_mid === undefined) patch.notified_mid = mid;
        else if (Math.abs(mid - j.notified_mid) > setting.change_minutes) {
          patch.notified_mid = mid;
          // Time simply passing brings the estimate down; only a rise is news.
          if (mid > j.notified_mid) notices.push(notice(j, "patient", "estimate_changed", `Your visit is now expected to take ${rangeText(...range)} more.`));
        }
      }
      Object.assign(j, patch);
    }
    if (Object.keys(patch).length) journeyPatches.push({ id: j.id, ...patch });
  }

  if (stepPatches.length) await db.JourneyStep.bulkUpdate(stepPatches.slice(0, 500));
  if (journeyPatches.length) await db.VisitJourney.bulkUpdate(journeyPatches.slice(0, 500));
  await saveNotices(db, notices);
}

// Time-driven checks (late patients, expired recalls, fasting that has ended)
// run at most once a minute per facility, from whichever screen asks first.
export async function refreshIfStale(db, tenantId) {
  const setting = await flowSetting(db, tenantId);
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  if (String(setting.refreshed_at || "") > cutoff) return;
  const mine = await db.FlowSetting.updateMany({ id: setting.id, refreshed_at: setting.refreshed_at || "" }, { $set: { refreshed_at: nowIso() } });
  forget(`setting:${tenantId}`);
  if (!changed(mine)) return;
  const blocked = asList(
    await db.JourneyStep.filter({ tenant_id: tenantId, journey_date: today(), state: "blocked" }, { limit: 500 }),
  );
  // Holds that have run out, plus one other at random so that a patient whose
  // update was missed (a dropped connection) is not left blocked for good.
  const due = blocked.filter((s) => ["fasting", "booked"].includes(s.blocked_code) && !(s.hold_until > nowIso()));
  const other = blocked[Math.floor(Math.random() * blocked.length)];
  for (const id of new Set([...due, ...(other ? [other] : [])].map((s) => s.journey_id))) await syncJourney(db, await db.VisitJourney.get(id));
  await refreshFlow(db, tenantId);
}

// ---------------------------------------------------------------------------
// Calling, no-shows, returning to the queue
// ---------------------------------------------------------------------------

const ticketTo = async (db, journey, stepRow, patch) => {
  if (stepRow.key === "consult" && journey.queue_ticket_id) await db.QueueTicket.update(journey.queue_ticket_id, patch);
};

// Returns true when this caller won the patient.
export async function claimStep(db, staff, { journey, step: item, point, manual, reason }) {
  const now = nowIso();
  const patientFree = await db.VisitJourney.updateMany(
    { id: journey.id, status: "active", active_step_id: "" },
    { $set: { active_step_id: item.id, claimed_at: now, stepped_out: false } },
  );
  if (!changed(patientFree)) return false;

  const undoPatient = () => db.VisitJourney.updateMany({ id: journey.id, active_step_id: item.id }, { $set: { active_step_id: "", claimed_at: "" } });
  if (point) {
    const roomFree = await db.ServicePoint.updateMany({ id: point.id, current_step_id: "", status: "open" }, { $set: { current_step_id: item.id, status: "busy" } });
    if (!changed(roomFree)) {
      await undoPatient();
      return false;
    }
  }

  const wait = minutesBetween(item.queued_at, now);
  const first = !item.called_at;
  const called = await db.JourneyStep.updateMany(
    { id: item.id, state: "ready" },
    {
      $set: {
        state: "called",
        last_call_at: now,
        recall_count: 0,
        service_point_id: point?.id || "",
        service_point_name: point?.name || "",
        staff_id: staff.user_id,
        staff_name: staff.full_name,
        // A second call after a no-show does not measure the queue.
        ...(first ? { called_at: now, actual_wait: wait } : {}),
        ...(first && item.predicted_high ? { estimate_hit: wait >= item.predicted_low && wait <= item.predicted_high } : {}),
      },
    },
  );
  if (!changed(called)) {
    await undoPatient();
    if (point) await db.ServicePoint.updateMany({ id: point.id, current_step_id: item.id }, { $set: { current_step_id: "", status: "open" } });
    return false;
  }

  await ticketTo(db, journey, item, { status: "called", called_at: now, called_by_name: staff.full_name });
  await logCall(db, staff, journey, item, manual ? "manual_pick" : "call", { point, reason });
  await saveNotices(db, [notice(journey, "patient", "called", point ? `Please go to ${point.name}${point.floor ? `, ${point.floor}` : ""}.` : "You are being called. Please go to the desk.")]);
  await writeAudit(db, staff, {
    action: "update",
    resourceType: "JourneyStep",
    resourceId: item.id,
    patientId: journey.patient_id,
    purpose: "patient flow",
    detail: `${journey.ticket_number} called for ${item.label}${point ? ` at ${point.name}` : ""}${manual ? ` out of order. Reason: ${reason}` : ""}`,
  });
  return true;
}

export async function claimNext(db, staff, point) {
  const setting = await flowSetting(db, staff.tenant_id);
  const scope = { tenant_id: staff.tenant_id, journey_date: today() };
  const [waiting, points] = await Promise.all([
    db.JourneyStep.filter({ ...scope, state: "ready", service_type: { $in: point.service_types } }, { sort: "queued_at", limit: 500 }),
    db.ServicePoint.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 100 }),
  ]);
  const pointRows = asList(points);
  const candidates = asList(waiting).filter((s) => eligible(point, s, pointRows));
  if (!candidates.length) return null;
  const journeys = asList(await db.VisitJourney.filter({ ...scope, status: "active", active_step_id: "" }, { limit: 1000 }));
  const ranked = rankSteps(candidates, Object.fromEntries(journeys.map((j) => [j.id, j])), setting, nowIso());
  for (const row of ranked) {
    if (await claimStep(db, staff, { journey: row.journey, step: row.step, point })) return row.step;
    // This room filled up meanwhile (the button was pressed twice): stop here.
    const fresh = await db.ServicePoint.get(point.id);
    if (fresh.current_step_id || fresh.status !== "open") return null;
  }
  return null;
}

export async function closePoint(db, staff, point) {
  if (point.current_step_id) throw new AccessError(`${point.name} still has a patient. Complete, transfer or mark a no-show first.`, "BUSY", 400);
  if (point.session_id) {
    const session = await db.ServicePointSession.get(point.session_id);
    const at = nowIso();
    await db.ServicePointSession.update(session.id, { ended_at: at, pauses: (session.pauses || []).map((p) => (p.to ? p : { ...p, to: at })) });
  }
  await db.ServicePoint.update(point.id, { status: "closed", current_staff_id: "", current_staff_name: "", current_types: [], session_id: "" });
  await writeAudit(db, staff, { action: "update", resourceType: "ServicePoint", resourceId: point.id, purpose: "patient flow", detail: `${point.name} closed` });
  await refreshFlow(db, staff.tenant_id);
}

// Puts a called or in-service step back in the queue.
export async function returnToQueue(db, journey, stepRow, patch) {
  const next = { state: "ready", service_point_id: "", service_point_name: "", staff_id: "", staff_name: "", started_at: "", recall_count: 0, ...patch };
  await db.JourneyStep.update(stepRow.id, next);
  await releaseRoom(db, journey.id, stepRow);
  await ticketTo(db, journey, stepRow, { status: "waiting_doctor", called_by_name: "", called_at: "", started_at: "" });
  return next;
}

export async function markNoShow(db, staff, journey, stepRow) {
  const next = await returnToQueue(db, journey, stepRow, {
    queued_at: nowIso(),
    no_show_count: (Number(stepRow.no_show_count) || 0) + 1,
    near_notified: false,
    overdue_alerted: false,
  });
  await logCall(db, staff, journey, stepRow, "no_show");
  await saveNotices(db, [
    notice(journey, "reception", "no_show", `${journey.ticket_number} did not come to ${stepRow.service_point_name || stepRow.label}. Moved to the end of the queue.`),
    notice(journey, "patient", "missed", "We called you but could not find you. You are still in the queue. Please tell the front desk you are here."),
  ]);
  await writeAudit(db, staff, {
    action: "update",
    resourceType: "JourneyStep",
    resourceId: stepRow.id,
    patientId: journey.patient_id,
    purpose: "patient flow",
    detail: `${journey.ticket_number} marked no-show for ${stepRow.label}`,
  });
  return next;
}
