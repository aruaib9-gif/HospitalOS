import "server-only";
// Attendance: clock-in on a ward device or by entering the ward code, late and
// no-show detection, and the month-end overtime export.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadActor, writeAudit } from "@/server/hospital/access";
import { LIVE_SHIFT } from "@/server/hospital/availability";
import {
  datesBetween,
  isWeekendDate,
  todayStr,
  workforceSetting,
} from "@/server/hospital/workforce";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const LATE_GRACE_MINUTES = 5;
const ABSENT_AFTER_MINUTES = 30;

// The code printed on the ward poster. It carries no patient data and no
// location tracking: it only proves the person was at the ward at that moment.
export function wardCode(unit, setting) {
  const secret = String(setting?.qr_secret || "ward").replace(/[^a-z0-9]/gi, "").toUpperCase();
  const code = String(unit?.code || unit?.id || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  return `WARD-${code}-${secret.slice(0, 4)}`;
}

async function myAssignmentToday(db, tenantId, staffId) {
  const today = todayStr();
  const rows = asList(
    await db.RosterAssignment.filter(
      { tenant_id: tenantId, staff_id: staffId, date: today, status: { $in: LIVE_SHIFT } },
      { limit: 10 },
    ),
  );
  return rows.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)))[0] || null;
}

export const getAttendanceBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ date: dateStr.optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "attendance.manage" });
    const date = data?.date || todayStr();

    const [assignments, events, units, setting] = await Promise.all([
      db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, date, status: { $in: LIVE_SHIFT } },
        { limit: 400 },
      ),
      db.AttendanceEvent.filter({ tenant_id: staff.tenant_id, date }, { sort: "at", limit: 600 }),
      db.Department.filter({ tenant_id: staff.tenant_id, status: "active" }, { sort: "name", limit: 100 }),
      workforceSetting(db, staff.tenant_id),
    ]);

    const eventList = asList(events);
    const unitList = asList(units);
    const now = Date.now();

    const rows = asList(assignments).map((a) => {
      const mine = eventList.filter((e) => e.assignment_id === a.id || (!e.assignment_id && e.staff_id === a.staff_id && e.date === date));
      const firstIn = mine.filter((e) => e.kind === "in").sort((x, y) => String(x.at).localeCompare(String(y.at)))[0];
      const lastOut = mine.filter((e) => e.kind === "out").sort((x, y) => String(y.at).localeCompare(String(x.at)))[0];
      const started = new Date(a.start_at).getTime();
      const actualHours = firstIn && lastOut
        ? Math.round(((new Date(lastOut.at).getTime() - new Date(firstIn.at).getTime()) / 3_600_000) * 10) / 10
        : firstIn
          ? Math.round(((now - new Date(firstIn.at).getTime()) / 3_600_000) * 10) / 10
          : 0;
      let state = "scheduled";
      if (firstIn) state = (firstIn.late_minutes || 0) > 0 ? "late" : "present";
      else if (now > started + ABSENT_AFTER_MINUTES * 60_000) state = "no_show";
      else if (now > started - 15 * 60_000) state = "due";
      return {
        id: a.id,
        staff_name: a.staff_name,
        staff_id: a.staff_id,
        staff_role: a.staff_role,
        unit_name: unitList.find((u) => u.id === a.unit_id)?.name || "Unit",
        shift_name: a.shift_name,
        shift_code: a.shift_code,
        start_at: a.start_at,
        end_at: a.end_at,
        rostered_hours: Number(a.hours) || 0,
        clock_in_at: firstIn?.at || "",
        clock_out_at: lastOut?.at || "",
        late_minutes: firstIn?.late_minutes || 0,
        method: firstIn?.method || "",
        actual_hours: actualHours,
        state,
      };
    });

    const unscheduled = eventList.filter((e) => !e.assignment_id && e.kind === "in").length;

    return {
      date,
      rows,
      units: unitList.map((u) => ({ id: u.id, name: u.name, code: wardCode(u, setting) })),
      counts: {
        scheduled: rows.length,
        present: rows.filter((r) => ["present", "late"].includes(r.state)).length,
        late: rows.filter((r) => r.state === "late").length,
        noShow: rows.filter((r) => r.state === "no_show").length,
        unscheduled,
      },
      today: todayStr(),
    };
  });

export const clockIn = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ unitId: z.string().min(1), code: z.string().min(2).max(40) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const me = actor.staff;
    const tenantId = actor.tenantId;

    const unit = await db.Department.get(data.unitId).catch(() => null);
    if (!unit || unit.tenant_id !== tenantId) throw new AccessError("Department not found.", "NOT_FOUND", 404);

    const setting = await workforceSetting(db, tenantId);
    const expected = wardCode(unit, setting);
    if (data.code.trim().toUpperCase() !== expected) {
      throw new AccessError(
        "That ward code does not match. Scan the poster on the ward, or ask the ward manager for the current code.",
        "BAD_CODE",
        400,
      );
    }

    const today = todayStr();
    const open = asList(
      await db.AttendanceEvent.filter(
        { tenant_id: tenantId, staff_id: me.id, date: today },
        { sort: "-at", limit: 10 },
      ),
    );
    if (open[0]?.kind === "in") {
      throw new AccessError("You are already clocked in today.", "ALREADY_IN", 400);
    }

    const assignment = await myAssignmentToday(db, tenantId, me.id);
    const now = new Date();
    const lateMinutes = assignment
      ? Math.max(0, Math.round((now.getTime() - new Date(assignment.start_at).getTime()) / 60_000) - LATE_GRACE_MINUTES)
      : 0;

    const event = await db.AttendanceEvent.create({
      tenant_id: tenantId,
      branch_id: unit.branch_id || "",
      unit_id: unit.id,
      staff_id: me.id,
      user_id: me.user_id,
      staff_name: me.full_name,
      assignment_id: assignment?.id || "",
      roster_id: assignment?.roster_id || "",
      date: today,
      kind: "in",
      at: now.toISOString(),
      method: "qr",
      late_minutes: lateMinutes,
      recorded_by_name: me.full_name,
      note: assignment ? "" : "Clocked in without a rostered shift",
    });

    await writeAudit(db, me, {
      action: "create",
      resourceType: "AttendanceEvent",
      resourceId: event.id,
      detail: `Clocked in at ${unit.name}${lateMinutes ? ` (${lateMinutes} min late)` : ""}`,
    });

    return { event, lateMinutes, shift: assignment ? { name: assignment.shift_name, start_at: assignment.start_at } : null };
  });

export const clockOut = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ unitId: z.string().min(1).optional(), note: z.string().max(200).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const me = actor.staff;
    const today = todayStr();

    const events = asList(
      await db.AttendanceEvent.filter(
        { tenant_id: actor.tenantId, staff_id: me.id, date: today },
        { sort: "-at", limit: 10 },
      ),
    );
    const lastIn = events.find((e) => e.kind === "in");
    if (!lastIn) throw new AccessError("You have not clocked in today.", "NOT_IN", 400);
    if (events[0]?.kind === "out") throw new AccessError("You are already clocked out.", "ALREADY_OUT", 400);

    const now = new Date();
    const workedHours = Math.round(((now.getTime() - new Date(lastIn.at).getTime()) / 3_600_000) * 10) / 10;

    const event = await db.AttendanceEvent.create({
      tenant_id: actor.tenantId,
      branch_id: lastIn.branch_id || "",
      unit_id: data.unitId || lastIn.unit_id || "",
      staff_id: me.id,
      user_id: me.user_id,
      staff_name: me.full_name,
      assignment_id: lastIn.assignment_id || "",
      roster_id: lastIn.roster_id || "",
      date: today,
      kind: "out",
      at: now.toISOString(),
      method: "qr",
      recorded_by_name: me.full_name,
      note: data.note || "",
    });

    await writeAudit(db, me, {
      action: "create",
      resourceType: "AttendanceEvent",
      resourceId: event.id,
      detail: `Clocked out after ${workedHours} h`,
    });

    return { event, workedHours };
  });

// Rostered against actual, with the counts payroll needs: nights, weekends,
// public holidays and overtime. CSV is produced from these rows.
export const getOvertimeReport = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ from: dateStr.optional(), to: dateStr.optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "attendance.manage" });
    const today = todayStr();
    const from = data?.from || `${today.slice(0, 7)}-01`;
    const to = data?.to || today;
    const dates = datesBetween(from, to);

    const [assignments, events, units, holidays] = await Promise.all([
      db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, date: { $gte: from, $lte: to }, status: { $in: ["published", "changed", "completed"] } },
        { limit: 1200 },
      ),
      db.AttendanceEvent.filter(
        { tenant_id: staff.tenant_id, date: { $gte: from, $lte: to } },
        { limit: 2000 },
      ),
      db.Department.filter({ tenant_id: staff.tenant_id }, { limit: 100 }),
      db.PublicHoliday.filter(
        { tenant_id: staff.tenant_id, date: { $gte: from, $lte: to } },
        { limit: 200 },
      ),
    ]);

    const holidayDates = new Set(asList(holidays).map((h) => h.date));
    const unitList = asList(units);
    const byStaff = new Map();

    for (const a of asList(assignments)) {
      const key = a.staff_id;
      if (!byStaff.has(key)) {
        byStaff.set(key, {
          staff_id: a.staff_id,
          staff_name: a.staff_name,
          staff_role: a.staff_role,
          unit_name: unitList.find((u) => u.id === a.unit_id)?.name || "",
          shifts: 0,
          rostered_hours: 0,
          actual_hours: 0,
          nights: 0,
          weekends: 0,
          holidays: 0,
          late_count: 0,
          no_shows: 0,
        });
      }
      const row = byStaff.get(key);
      row.shifts += 1;
      row.rostered_hours += Number(a.hours) || 0;
      if (a.kind === "night") row.nights += 1;
      if (a.is_weekend || isWeekendDate(a.date)) row.weekends += 1;
      if (holidayDates.has(a.date)) row.holidays += 1;
    }

    for (const e of asList(events)) {
      const row = byStaff.get(e.staff_id);
      if (!row) continue;
      if (e.kind === "in" && (e.late_minutes || 0) > 0) row.late_count += 1;
    }

    // Actual hours come from the in/out pairs per staff per day.
    const byDay = new Map();
    for (const e of asList(events)) {
      const key = `${e.staff_id}|${e.date}`;
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(e);
    }
    for (const [, list] of byDay) {
      const staffId = list[0].staff_id;
      const row = byStaff.get(staffId);
      if (!row) continue;
      const sorted = list.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
      let openAt = null;
      for (const e of sorted) {
        if (e.kind === "in") openAt = new Date(e.at).getTime();
        if (e.kind === "out" && openAt) {
          row.actual_hours += (new Date(e.at).getTime() - openAt) / 3_600_000;
          openAt = null;
        }
      }
    }

    const rows = [...byStaff.values()]
      .map((r) => {
        const actual = Math.round(r.actual_hours * 10) / 10;
        const rostered = Math.round(r.rostered_hours * 10) / 10;
        return {
          ...r,
          rostered_hours: rostered,
          actual_hours: actual,
          overtime_hours: Math.round(Math.max(0, actual - rostered) * 10) / 10,
          variance_hours: Math.round((actual - rostered) * 10) / 10,
          no_shows: 0,
        };
      })
      .sort((a, b) => a.staff_name.localeCompare(b.staff_name));

    const noShowRows = asList(assignments).filter((a) => a.status === "absent");
    for (const a of noShowRows) {
      const row = rows.find((r) => r.staff_id === a.staff_id);
      if (row) row.no_shows += 1;
    }

    return {
      from,
      to,
      days: dates.length,
      rows,
      totals: {
        staff: rows.length,
        rostered: Math.round(rows.reduce((s, r) => s + r.rostered_hours, 0) * 10) / 10,
        actual: Math.round(rows.reduce((s, r) => s + r.actual_hours, 0) * 10) / 10,
        overtime: Math.round(rows.reduce((s, r) => s + r.overtime_hours, 0) * 10) / 10,
        nights: rows.reduce((s, r) => s + r.nights, 0),
        weekends: rows.reduce((s, r) => s + r.weekends, 0),
        holidays: rows.reduce((s, r) => s + r.holidays, 0),
      },
    };
  });

export const recordAttendance = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      assignmentId: z.string().min(1),
      kind: z.enum(["in", "out", "absent"]),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "attendance.manage" });
    const assignment = await db.RosterAssignment.get(data.assignmentId).catch(() => null);
    if (!assignment || assignment.tenant_id !== staff.tenant_id) {
      throw new AccessError("Assignment not found.", "NOT_FOUND", 404);
    }

    if (data.kind === "absent") {
      await db.RosterAssignment.update(assignment.id, { status: "absent" });
    } else {
      await db.AttendanceEvent.create({
        tenant_id: staff.tenant_id,
        branch_id: assignment.branch_id || "",
        unit_id: assignment.unit_id,
        staff_id: assignment.staff_id,
        user_id: assignment.user_id || "",
        staff_name: assignment.staff_name,
        assignment_id: assignment.id,
        roster_id: assignment.roster_id,
        date: assignment.date,
        kind: data.kind,
        at: new Date().toISOString(),
        method: "ward_device",
        late_minutes: 0,
        recorded_by_name: staff.full_name,
        note: data.note || "Recorded at the ward device",
      });
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "AttendanceEvent",
      resourceId: assignment.id,
      detail: `${data.kind === "absent" ? "Marked no-show" : `Recorded clock-${data.kind}`} for ${assignment.staff_name}`,
    });
    return { ok: true };
  });