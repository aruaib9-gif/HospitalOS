import "server-only";
// Setup of rooms, screens and rules, and the end-of-day report. The report
// holds counts and times only: no patient, no clinical content.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, denyForeign, writeAudit } from "@/server/hospital/access";
import { MODALITY_NAMES, PRIORITY_GROUPS, SERVICE_TYPES, quantile } from "@/lib/hospital/flowCore";
import { closePoint, flowSetting, journeyTemplates, newToken, refreshFlow, refreshIfStale, saveSetting, today } from "@/server/hospital/flow";

const recordId = z.string().max(60);
const audit = (db, staff, type, id, detail) => writeAudit(db, staff, { action: "settings_update", resourceType: type, resourceId: id, purpose: "patient flow setup", detail });

async function own(db, staff, entity, id) {
  const row = await db[entity].get(id).catch(() => null);
  if (!row || row.tenant_id !== staff.tenant_id) await denyForeign(db, staff, entity, id);
  return row;
}

export const getFlowSetup = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    const scope = { tenant_id: staff.tenant_id };
    const [points, screens, setting, templates, clinics, units, branches] = await Promise.all([
      db.ServicePoint.filter({ ...scope, is_active: true }, { sort: "sort_order", limit: 100 }),
      db.DisplayScreen.filter(scope, { sort: "name", limit: 50 }),
      flowSetting(db, staff.tenant_id),
      journeyTemplates(db, staff.tenant_id),
      db.Clinic.filter({ ...scope, status: "active" }, { sort: "name", limit: 60 }),
      db.Department.filter({ ...scope, status: "active" }, { sort: "name", limit: 100 }),
      db.Branch.filter(scope, { sort: "name", limit: 50 }),
    ]);
    const { stats: _stats, ...rules } = setting;
    const named = (rows) => asList(rows).map((r) => ({ id: r.id, name: r.name }));
    return { points: asList(points), screens: asList(screens), rules, templates, clinics: named(clinics), units: named(units), branches: named(branches) };
  });

export const saveServicePoint = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: recordId.optional(),
      name: z.string().trim().min(2).max(60),
      service_types: z.array(z.enum(Object.keys(SERVICE_TYPES))).min(1).max(11),
      clinic_ids: z.array(recordId).max(60),
      modalities: z.array(z.enum(Object.keys(MODALITY_NAMES))).max(6),
      branch_id: recordId,
      unit_id: recordId,
      floor: z.string().trim().max(40),
      directions: z.string().trim().max(200),
      auto_call: z.boolean(),
      sort_order: z.number().int().min(0).max(999),
    }),
  )
  .handler(async ({ data: { id, ...fields }, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    let point;
    if (id) {
      await own(db, staff, "ServicePoint", id);
      point = await db.ServicePoint.update(id, fields);
    } else {
      point = await db.ServicePoint.create({ ...fields, tenant_id: staff.tenant_id, status: "closed", current_step_id: "", current_staff_id: "", current_staff_name: "", session_id: "", is_active: true });
    }
    await audit(db, staff, "ServicePoint", point.id, `${fields.name} ${id ? "updated" : "added"}`);
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

// Closes a room somebody forgot to close, and optionally retires it. A retired
// room is kept so past reports still name it.
export const closeServicePoint = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: recordId, retire: z.boolean() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    const point = await own(db, staff, "ServicePoint", data.id);
    await closePoint(db, staff, point);
    if (data.retire) await db.ServicePoint.update(point.id, { is_active: false });
    return { ok: true };
  });

export const saveScreen = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: recordId.optional(), name: z.string().trim().min(2).max(60), branch_id: recordId, point_ids: z.array(recordId).max(100) }))
  .handler(async ({ data: { id, ...fields }, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    if (id) await own(db, staff, "DisplayScreen", id);
    const screen = id ? await db.DisplayScreen.update(id, fields) : await db.DisplayScreen.create({ ...fields, tenant_id: staff.tenant_id, token: newToken() });
    await audit(db, staff, "DisplayScreen", screen.id, `Screen ${fields.name} ${id ? "updated" : "added"}`);
    return { ok: true };
  });

export const deleteScreen = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: recordId }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    const screen = await own(db, staff, "DisplayScreen", data.id);
    await db.DisplayScreen.delete(screen.id);
    await audit(db, staff, "DisplayScreen", screen.id, `Screen ${screen.name} removed`);
    return { ok: true };
  });

export const saveFlowRules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      payment_mode: z.enum(["before", "after", "none"]),
      groups: z.array(z.enum(Object.keys(PRIORITY_GROUPS))).max(5),
      appointment_priority: z.boolean(),
      overdue_minutes: z.number().int().min(0).max(240),
      arrival_minutes: z.number().int().min(1).max(60),
      max_recalls: z.number().int().min(0).max(5),
      walking_minutes: z.number().int().min(0).max(30),
      change_minutes: z.number().int().min(5).max(60),
      sensitive_clinic_ids: z.array(recordId).max(60),
      sensitive_imaging: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.configure" });
    const setting = await flowSetting(db, staff.tenant_id);
    await saveSetting(db, setting, { ...data, updated_by_name: staff.full_name });
    await audit(db, staff, "FlowSetting", setting.id, "Patient flow rules updated");
    await refreshFlow(db, staff.tenant_id);
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const ms = (iso) => new Date(iso).getTime();

// Minutes a room stood open and empty while somebody it could serve waited.
function idleMinutes({ point, sessions, served, waits, end }) {
  let total = 0;
  for (const session of sessions) {
    const stop = session.ended_at ? ms(session.ended_at) : end;
    for (let t = ms(session.started_at); t < stop; t += 60_000) {
      const paused = (session.pauses || []).some((p) => ms(p.from) <= t && t < (p.to ? ms(p.to) : end));
      const busy = served.some((s) => ms(s.called_at || s.started_at) <= t && t < (s.completed_at ? ms(s.completed_at) : end));
      if (paused || busy) continue;
      if (waits.some((w) => (point.service_types || []).includes(w.type) && w.from <= t && t < w.to)) total += 1;
    }
  }
  return total;
}

export const getFlowReport = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "flow.report" });
    if (data.date > today()) throw new AccessError("Choose today or an earlier date.", "BAD_DATE", 400);
    if (data.date === today()) await refreshIfStale(db, staff.tenant_id);
    const scope = { tenant_id: staff.tenant_id };
    const weekStart = new Date(ms(`${data.date}T12:00:00Z`) - 13 * 86_400_000).toISOString().slice(0, 10);
    const [pointRows, stepRows, sessionRows, callRows, journeyCounts, trendRows] = await Promise.all([
      db.ServicePoint.filter(scope, { sort: "sort_order", limit: 200 }),
      db.JourneyStep.filter({ ...scope, journey_date: data.date }, { sort: "sequence", limit: 5000 }),
      db.ServicePointSession.filter({ ...scope, session_date: data.date }, { limit: 500 }),
      db.QueueCall.filter({ ...scope, journey_date: data.date, kind: "no_show" }, { limit: 1000 }),
      db.VisitJourney.aggregate({ query: { ...scope, journey_date: data.date }, groupBy: "status" }),
      db.JourneyStep.aggregate({ query: { ...scope, journey_date: { $gte: weekStart, $lte: data.date }, actual_wait: { $gte: 0 } }, groupBy: "journey_date", avg: ["actual_wait"] }),
    ]);
    const steps = asList(stepRows);
    const sessions = asList(sessionRows);
    const noShows = asList(callRows);
    const isToday = data.date === today();
    const end = isToday ? Date.now() : ms(`${data.date}T22:59:59Z`);
    const waits = steps
      .filter((s) => s.ready_at)
      .map((s) => ({ type: s.service_type, from: ms(s.ready_at), to: s.called_at ? ms(s.called_at) : s.completed_at ? ms(s.completed_at) : end }));
    const accuracy = (rows) => {
      const judged = rows.filter((s) => typeof s.estimate_hit === "boolean" && s.predicted_high);
      return judged.length ? Math.round((judged.filter((s) => s.estimate_hit).length / judged.length) * 100) : null;
    };
    const round = (v) => (v === null ? null : Math.round(v));

    const points = asList(pointRows)
      .filter((p) => p.is_active !== false || sessions.some((s) => s.point_id === p.id))
      .map((p) => {
        const mine = steps.filter((s) => s.service_point_id === p.id);
        const served = mine.filter((s) => s.state === "completed");
        const waited = mine.map((s) => s.actual_wait).filter((v) => Number.isFinite(v));
        return {
          id: p.id,
          name: p.name,
          status: isToday ? p.status : "",
          staff_name: isToday ? p.current_staff_name || "" : "",
          waiting: isToday ? steps.filter((s) => s.state === "ready" && (p.service_types || []).includes(s.service_type)).length : null,
          served: served.length,
          wait_median: round(quantile(waited, 0.5)),
          wait_p90: round(quantile(waited, 0.9)),
          service_median: round(quantile(served.filter((s) => s.started_at).map((s) => (ms(s.completed_at) - ms(s.started_at)) / 60_000), 0.5)),
          idle: idleMinutes({ point: p, sessions: sessions.filter((s) => s.point_id === p.id), served: mine, waits, end }),
          no_shows: noShows.filter((c) => c.point_id === p.id).length,
          accuracy: accuracy(mine),
        };
      });

    // Average wait by service and by the hour patients were called.
    const heat = {};
    for (const s of steps) {
      if (!s.called_at || !Number.isFinite(s.actual_wait)) continue;
      const hour = new Date(ms(s.called_at) + 3_600_000).getUTCHours();
      const cell = ((heat[s.service_type] ||= {})[hour] ||= []);
      cell.push(s.actual_wait);
    }
    const counts = Object.fromEntries((journeyCounts.rows || []).map((r) => [r.status, r.count]));
    return {
      is_today: isToday,
      points,
      totals: {
        visits: Object.values(counts).reduce((a, b) => a + b, 0),
        active: counts.active || 0,
        completed: counts.completed || 0,
        left: counts.left || 0,
        no_shows: noShows.length,
        wait_median: round(quantile(steps.map((s) => s.actual_wait), 0.5)),
        accuracy: accuracy(steps),
      },
      heat: Object.entries(heat).map(([type, hours]) => ({
        service: SERVICE_TYPES[type].label,
        hours: Object.fromEntries(Object.entries(hours).map(([h, v]) => [h, Math.round(v.reduce((a, b) => a + b, 0) / v.length)])),
      })),
      trend: (trendRows.rows || []).map((r) => ({ date: r.journey_date, wait: Math.round(r.avg_actual_wait), called: r.count })).sort((a, b) => a.date.localeCompare(b.date)),
    };
  });
