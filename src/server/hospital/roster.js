import "server-only";
// Rosters: the grid a unit manager builds, the rules it must satisfy, and the
// published version staff see on their phones.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadActor, writeAudit } from "@/server/hospital/access";
import { LIVE_SHIFT } from "@/server/hospital/availability";
import {
  BODY_BY_ROLE,
  DAY_LABEL,
  addDays,
  computeGaps,
  datesBetween,
  fatigueWarnings,
  holidayMap,
  isLicensedFor,
  isWeekendDate,
  loadCredentialIndex,
  shiftWindow,
  staffRoleMap,
  suggestAssignments,
  todayStr,
  workforceSetting,
} from "@/server/hospital/workforce";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const OVERRIDE_HOURS = 24;

async function rosterOr404(db, rosterId, tenantId) {
  const roster = await db.Roster.get(rosterId).catch(() => null);
  if (!roster || roster.tenant_id !== tenantId) throw new AccessError("Roster not found.", "NOT_FOUND", 404);
  return roster;
}

async function unitOf(db, unitId, tenantId) {
  const unit = await db.Department.get(unitId).catch(() => null);
  if (!unit || unit.tenant_id !== tenantId) throw new AccessError("Department not found.", "NOT_FOUND", 404);
  return unit;
}

// A roster belongs to a department (kept in unit_id). A head runs their own
// department; anyone holding roster.edit runs them all.
function canEditUnit(actor, unit) {
  if (actor.permissions.has("roster.edit")) return true;
  return !!unit.head_staff_id && unit.head_staff_id === actor.staff.id;
}

async function gapsFor(db, roster) {
  const [templates, requirements, assignments] = await Promise.all([
    db.ShiftTemplate.filter({ tenant_id: roster.tenant_id, unit_id: roster.unit_id, is_active: true }, { limit: 60 }),
    db.StaffingRequirement.filter({ tenant_id: roster.tenant_id, unit_id: roster.unit_id, is_active: true }, { limit: 120 }),
    db.RosterAssignment.filter({ tenant_id: roster.tenant_id, roster_id: roster.id }, { limit: 600 }),
  ]);
  const assignmentList = asList(assignments).filter((a) => a.status !== "cancelled");
  const credentials = await loadCredentialIndex(db, roster.tenant_id, assignmentList.map((a) => a.staff_id));
  return computeGaps({
    dates: datesBetween(roster.period_start, roster.period_end),
    templates: asList(templates),
    requirements: asList(requirements),
    assignments: assignmentList,
    credentials,
  });
}

// ---------------------------------------------------------------------------
// Board: everything the roster screen needs to start
// ---------------------------------------------------------------------------

export const getRosterBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });

    const [units, templates, requirements, rosters, profiles, roles, setting, holidays] =
      await Promise.all([
        db.Department.filter({ tenant_id: staff.tenant_id, status: "active" }, { sort: "name", limit: 100 }),
        db.ShiftTemplate.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 120 }),
        db.StaffingRequirement.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 200 }),
        db.Roster.filter({ tenant_id: staff.tenant_id }, { sort: "-period_start", limit: 60 }),
        db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { sort: "full_name", limit: 300 }),
        staffRoleMap(db, staff.tenant_id),
        workforceSetting(db, staff.tenant_id),
        holidayMap(db, staff.tenant_id, addDays(todayStr(), -30), addDays(todayStr(), 400)),
      ]);

    const unitList = asList(units).map((u) => ({ ...u, can_edit: canEditUnit(actor, u) }));
    const people = asList(profiles).map((p) => {
      const role = roles.get(p.id)?.role_key || "";
      return {
        id: p.id,
        full_name: p.full_name,
        role_key: role,
        grade: p.grade || "",
        home_unit_id: p.home_unit_id || "",
        required_body: BODY_BY_ROLE[role] || "",
        licence_expiry: p.licence_expiry || "",
      };
    });

    return {
      units: unitList,
      templates: asList(templates),
      requirements: asList(requirements),
      rosters: asList(rosters),
      staff: people,
      setting: {
        licence_enforcement: setting.licence_enforcement,
        licence_grace_days: Number(setting.licence_grace_days) || 0,
        min_rest_hours: Number(setting.min_rest_hours) || 11,
        max_hours_week: Number(setting.max_hours_week) || 48,
      },
      holidays: [...holidays.entries()].map(([date, name]) => ({ date, name })),
      canEdit: actor.permissions.has("roster.edit") || unitList.some((u) => u.can_edit),
      canPublish: actor.permissions.has("roster.publish"),
      canOverride: actor.permissions.has("roster.override"),
      canConfigure: actor.permissions.has("workforce.settings"),
      myStaffId: staff.id,
      today: todayStr(),
    };
  });

// ---------------------------------------------------------------------------
// One roster
// ---------------------------------------------------------------------------

export const getRoster = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ rosterId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });
    const roster = await rosterOr404(db, data.rosterId, staff.tenant_id);
    const unit = await unitOf(db, roster.unit_id, staff.tenant_id);

    const [assignments, templates, requirements, profiles, roles, setting, holidays] =
      await Promise.all([
        db.RosterAssignment.filter({ tenant_id: staff.tenant_id, roster_id: roster.id }, { limit: 600 }),
        db.ShiftTemplate.filter({ tenant_id: staff.tenant_id, unit_id: roster.unit_id, is_active: true }, { sort: "sort_order", limit: 60 }),
        db.StaffingRequirement.filter({ tenant_id: staff.tenant_id, unit_id: roster.unit_id, is_active: true }, { limit: 120 }),
        db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { sort: "full_name", limit: 300 }),
        staffRoleMap(db, staff.tenant_id),
        workforceSetting(db, staff.tenant_id),
        holidayMap(db, staff.tenant_id, roster.period_start, roster.period_end),
      ]);

    const assignmentList = asList(assignments).filter((a) => a.status !== "cancelled");
    const credentials = await loadCredentialIndex(db, staff.tenant_id, assignmentList.map((a) => a.staff_id));
    const templateList = asList(templates);
    const dates = datesBetween(roster.period_start, roster.period_end);

    const gaps = computeGaps({
      dates,
      templates: templateList,
      requirements: asList(requirements),
      assignments: assignmentList,
      credentials,
    });

    const people = asList(profiles)
      .map((p) => {
        const role = roles.get(p.id)?.role_key || "";
        return {
          id: p.id,
          full_name: p.full_name,
          role_key: role,
          grade: p.grade || "",
          home_unit_id: p.home_unit_id || "",
          required_body: BODY_BY_ROLE[role] || "",
        };
      })
      .filter((p) => p.role_key);

    return {
      roster,
      unit,
      dates: dates.map((date) => ({
        date,
        day: DAY_LABEL[new Date(`${date}T12:00:00+01:00`).getUTCDay()],
        holiday: holidays.get(date) || "",
        weekend: isWeekendDate(date),
      })),
      assignments: assignmentList,
      templates: templateList,
      requirements: asList(requirements),
      staff: people,
      gaps,
      holidayCount: holidays.size,
      permissions: {
        canEdit: canEditUnit(actor, unit) || actor.permissions.has("roster.edit"),
        canPublish: actor.permissions.has("roster.publish"),
        canOverride: actor.permissions.has("roster.override"),
        canConfigure: actor.permissions.has("workforce.settings"),
      },
      setting: {
        licence_enforcement: setting.licence_enforcement,
        licence_grace_days: Number(setting.licence_grace_days) || 0,
        min_rest_hours: Number(setting.min_rest_hours) || 11,
        max_hours_week: Number(setting.max_hours_week) || 48,
        max_consecutive_nights: Number(setting.max_consecutive_nights) || 4,
        post_call_off: setting.post_call_off !== false,
      },
      today: todayStr(),
    };
  });

export const createRoster = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ unitId: z.string().min(1), periodStart: dateStr, periodEnd: dateStr }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });
    const unit = await unitOf(db, data.unitId, staff.tenant_id);
    if (!canEditUnit(actor, unit)) {
      throw new AccessError("Only the head of department, head of nursing or medical director can build this roster.", "ROLE_DENIED");
    }
    if (data.periodEnd < data.periodStart) {
      throw new AccessError("The period must end after it starts.", "BAD_PERIOD", 400);
    }

    const roster = await db.Roster.create({
      tenant_id: staff.tenant_id,
      branch_id: unit.branch_id || staff.branch_id || "",
      unit_id: unit.id,
      unit_name: unit.name,
      period_start: data.periodStart,
      period_end: data.periodEnd,
      status: "draft",
      version: 1,
      created_by_name: staff.full_name,
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Roster",
      resourceId: roster.id,
      detail: `Draft roster for ${unit.name}, ${data.periodStart} to ${data.periodEnd}`,
    });
    return roster;
  });

// ---------------------------------------------------------------------------
// Auto-suggest
// ---------------------------------------------------------------------------

export const autoSuggestRoster = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ rosterId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });
    const roster = await rosterOr404(db, data.rosterId, staff.tenant_id);
    const unit = await unitOf(db, roster.unit_id, staff.tenant_id);
    if (!canEditUnit(actor, unit)) {
      throw new AccessError("Only the head of department, head of nursing or medical director can draft this roster.", "ROLE_DENIED");
    }
    if (roster.status === "closed") throw new AccessError("This roster is closed.", "BAD_STATE", 400);

    const [templates, requirements, profiles, roles, setting, leave, existing] = await Promise.all([
      db.ShiftTemplate.filter({ tenant_id: staff.tenant_id, unit_id: roster.unit_id, is_active: true }, { limit: 60 }),
      db.StaffingRequirement.filter({ tenant_id: staff.tenant_id, unit_id: roster.unit_id, is_active: true }, { limit: 120 }),
      db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 300 }),
      staffRoleMap(db, staff.tenant_id),
      workforceSetting(db, staff.tenant_id),
      db.LeaveRequest.filter({ tenant_id: staff.tenant_id, status: "approved" }, { limit: 400 }),
      db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, date: { $gte: addDays(roster.period_start, -7), $lte: roster.period_end } },
        { limit: 800 },
      ),
    ]);

    const templateList = asList(templates);
    if (!templateList.length) {
      throw new AccessError("Add shift templates for this department first.", "NO_TEMPLATES", 400);
    }

    const people = asList(profiles).map((p) => ({
      ...p,
      staff_role: roles.get(p.id)?.role_key || "",
    }));
    const credentials = await loadCredentialIndex(db, staff.tenant_id, people.map((p) => p.id));
    const holidays = await holidayMap(db, staff.tenant_id, roster.period_start, roster.period_end);

    const outside = asList(existing).filter((a) => a.roster_id !== roster.id && a.status !== "cancelled");
    const { assignments, gaps } = suggestAssignments({
      dates: datesBetween(roster.period_start, roster.period_end),
      templates: templateList,
      requirements: asList(requirements),
      staff: people,
      credentials,
      existing: outside,
      leaveBlocks: asList(leave),
      holidays,
      rules: setting,
      setting,
    });

    // The draft is regenerated from scratch; a published roster is never touched.
    const current = asList(
      await db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, roster_id: roster.id, status: "draft" },
        { limit: 600 },
      ),
    );
    if (current.length) {
      await db.RosterAssignment.deleteMany({ roster_id: roster.id, status: "draft" });
    }

    const created = assignments.length
      ? await db.RosterAssignment.bulkCreate(
          assignments.map((a) => ({
            ...a,
            tenant_id: staff.tenant_id,
            branch_id: roster.branch_id || "",
            roster_id: roster.id,
            unit_id: roster.unit_id,
          })),
        )
      : [];

    const kept = asList(
      await db.RosterAssignment.filter({ tenant_id: staff.tenant_id, roster_id: roster.id }, { limit: 600 }),
    );
    await db.Roster.update(roster.id, {
      assignment_count: kept.length,
      gap_count: gaps.length,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Roster",
      resourceId: roster.id,
      detail: `Auto-suggest drafted ${created.length} assignment(s) with ${gaps.length} gap(s)`,
    });

    return { created: created.length, gaps: gaps.length };
  });

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

export const saveAssignment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      rosterId: z.string().min(1),
      staffId: z.string().min(1),
      date: dateStr,
      shiftTemplateId: z.string().min(1),
      overrideReason: z.string().max(300).optional(),
      replaceAssignmentId: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });
    const roster = await rosterOr404(db, data.rosterId, staff.tenant_id);
    const unit = await unitOf(db, roster.unit_id, staff.tenant_id);
    if (!canEditUnit(actor, unit)) {
      throw new AccessError("Only the head of department, head of nursing or medical director can change this roster.", "ROLE_DENIED");
    }
    if (roster.status === "closed") throw new AccessError("This roster is closed and can no longer change.", "BAD_STATE", 400);
    if (data.date < roster.period_start || data.date > roster.period_end) {
      throw new AccessError("That date is outside this roster's period.", "BAD_DATE", 400);
    }

    const template = await db.ShiftTemplate.get(data.shiftTemplateId).catch(() => null);
    if (!template || template.tenant_id !== staff.tenant_id || template.unit_id !== roster.unit_id) {
      throw new AccessError("That shift does not belong to this department.", "BAD_SHIFT", 400);
    }

    const person = await db.StaffProfile.get(data.staffId).catch(() => null);
    if (!person || person.tenant_id !== staff.tenant_id) throw new AccessError("Staff member not found.", "NOT_FOUND", 404);

    const roles = await staffRoleMap(db, staff.tenant_id);
    const role = roles.get(person.id)?.role_key || "";
    const setting = await workforceSetting(db, staff.tenant_id);

    // 1 — licence on the date of the shift, not today.
    const index = await loadCredentialIndex(db, staff.tenant_id, [person.id]);
    const licence = await isLicensedFor(db, {
      staff: { ...person, staff_role: role },
      activity: "a clinical shift",
      date: data.date,
      requiredCerts: (unit.required_certifications || []).filter(Boolean),
      index,
      strict: true,
    });

    const override = data.overrideReason?.trim();
    const overrideValid = !!override && actor.permissions.has("roster.override");
    if (!licence.allowed && !overrideValid) {
      throw new AccessError(
        `${person.full_name} cannot be rostered on ${data.date}: ${licence.reason}`,
        "LICENCE_INVALID",
      );
    }

    // 2 — leave blocks rostering.
    const leave = asList(
      await db.LeaveRequest.filter(
        { tenant_id: staff.tenant_id, staff_id: person.id, status: "approved" },
        { limit: 60 },
      ),
    ).filter((l) => l.start_date <= data.date && l.end_date >= data.date);
    if (leave.length && !overrideValid) {
      throw new AccessError(
        `${person.full_name} is on approved ${leave[0].leave_type} leave on ${data.date}.`,
        "ON_LEAVE",
      );
    }

    // 3 — fatigue rules.
    const existing = asList(
      await db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, staff_id: person.id, date: { $gte: addDays(data.date, -14), $lte: addDays(data.date, 14) } },
        { limit: 200 },
      ),
    ).filter((a) => a.status !== "cancelled" && a.id !== data.replaceAssignmentId);

    const window = shiftWindow(data.date, template);
    const warnings = fatigueWarnings({
      existing,
      candidate: { date: data.date, ...window, kind: template.kind },
      rules: setting,
    });

    const clash = existing.find((a) => a.date === data.date && a.shift_template_id === template.id);
    if (clash) {
      throw new AccessError(`${person.full_name} already holds that shift.`, "DUPLICATE", 400);
    }

    const published = roster.status !== "draft";
    const payload = {
      tenant_id: staff.tenant_id,
      branch_id: roster.branch_id || "",
      roster_id: roster.id,
      unit_id: roster.unit_id,
      staff_id: person.id,
      user_id: person.user_id || "",
      staff_name: person.full_name,
      staff_role: role,
      grade: person.grade || "",
      date: data.date,
      shift_template_id: template.id,
      shift_code: template.code,
      shift_name: template.name,
      kind: template.kind || "day",
      ...window,
      is_weekend: isWeekendDate(data.date),
      is_public_holiday: false,
      status: published ? "changed" : "draft",
      licence_state: licence.state,
      warnings,
      override_by_id: overrideValid ? staff.user_id : "",
      override_by_name: overrideValid ? staff.full_name : "",
      override_at: overrideValid ? new Date().toISOString() : "",
      override_reason: overrideValid ? override : "",
      override_expires_at: overrideValid
        ? new Date(Date.now() + OVERRIDE_HOURS * 3_600_000).toISOString()
        : "",
    };

    const saved = data.replaceAssignmentId
      ? await db.RosterAssignment.update(data.replaceAssignmentId, payload)
      : await db.RosterAssignment.create(payload);

    const total = await db.RosterAssignment.count({ tenant_id: staff.tenant_id, roster_id: roster.id });
    const gaps = await gapsFor(db, roster);
    await db.Roster.update(roster.id, {
      assignment_count: total,
      gap_count: gaps.length,
      ...(published
        ? { status: "amended", version: (Number(roster.version) || 1) + 1, override_reason: overrideValid ? override : roster.override_reason || "" }
        : {}),
    });

    await writeAudit(db, staff, {
      action: overrideValid ? "approve" : "update",
      resourceType: "RosterAssignment",
      resourceId: saved.id,
      detail: `${person.full_name} rostered ${data.date} ${template.name}${overrideValid ? ` — override: ${override}` : ""}${warnings.length ? ` (${warnings.length} rule warning)` : ""}`,
    });

    return { assignment: saved, warnings, licence, gaps: gaps.length };
  });

export const removeAssignment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ assignmentId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.view" });
    const assignment = await db.RosterAssignment.get(data.assignmentId).catch(() => null);
    if (!assignment || assignment.tenant_id !== staff.tenant_id) {
      throw new AccessError("Assignment not found.", "NOT_FOUND", 404);
    }
    const roster = await rosterOr404(db, assignment.roster_id, staff.tenant_id);
    const unit = await unitOf(db, roster.unit_id, staff.tenant_id);
    if (!canEditUnit(actor, unit)) throw new AccessError("You cannot change this roster.", "ROLE_DENIED");
    if (roster.status === "closed") throw new AccessError("This roster is closed.", "BAD_STATE", 400);

    const published = roster.status !== "draft";
    if (published) {
      await db.RosterAssignment.update(assignment.id, { status: "cancelled" });
    } else {
      await db.RosterAssignment.delete(assignment.id);
    }

    const total = await db.RosterAssignment.count({
      tenant_id: staff.tenant_id,
      roster_id: roster.id,
      status: { $ne: "cancelled" },
    });
    const gaps = await gapsFor(db, roster);
    await db.Roster.update(roster.id, {
      assignment_count: total,
      gap_count: gaps.length,
      ...(published ? { status: "amended", version: (Number(roster.version) || 1) + 1 } : {}),
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "RosterAssignment",
      resourceId: assignment.id,
      detail: `Removed ${assignment.staff_name} from ${assignment.date} ${assignment.shift_name}`,
    });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Publish / close
// ---------------------------------------------------------------------------

export const publishRoster = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ rosterId: z.string().min(1), overrideReason: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "roster.publish" });
    const roster = await rosterOr404(db, data.rosterId, staff.tenant_id);
    if (roster.status === "closed") throw new AccessError("This roster is closed.", "BAD_STATE", 400);

    const assignments = asList(
      await db.RosterAssignment.filter(
        { tenant_id: staff.tenant_id, roster_id: roster.id, status: { $ne: "cancelled" } },
        { limit: 600 },
      ),
    );
    if (!assignments.length) {
      throw new AccessError("An empty roster cannot be published.", "EMPTY_ROSTER", 400);
    }

    const gaps = await gapsFor(db, roster);
    const reason = data.overrideReason?.trim();
    if (gaps.length && !(reason && actor.permissions.has("roster.override"))) {
      const first = gaps[0];
      throw new AccessError(
        `This roster still has ${gaps.length} staffing gap(s) — ${first.detail} on ${first.date}. Fill them, or the medical director may publish with a stated reason.`,
        "STAFFING_GAP",
      );
    }

    const at = new Date().toISOString();
    const version = roster.status === "draft" ? Number(roster.version) || 1 : (Number(roster.version) || 1) + 1;

    await db.RosterAssignment.updateMany(
      { tenant_id: staff.tenant_id, roster_id: roster.id, status: { $in: ["draft", "changed"] } },
      { $set: { status: "published" } },
    );

    const updated = await db.Roster.update(roster.id, {
      status: "published",
      version,
      gap_count: gaps.length,
      override_reason: reason || roster.override_reason || "",
      published_by_id: staff.user_id,
      published_by_name: staff.full_name,
      published_at: at,
    });

    await writeAudit(db, staff, {
      action: "approve",
      resourceType: "Roster",
      resourceId: roster.id,
      detail: `Published v${version} for ${roster.unit_name}${reason ? ` with override: ${reason}` : ""}${gaps.length ? ` (${gaps.length} gap(s))` : ""}`,
    });

    return { roster: updated, version, gaps: gaps.length };
  });

export const closeRoster = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ rosterId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "roster.publish" });
    const roster = await rosterOr404(db, data.rosterId, staff.tenant_id);
    const updated = await db.Roster.update(roster.id, {
      status: "closed",
      closed_by_name: staff.full_name,
      closed_at: new Date().toISOString(),
    });
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Roster",
      resourceId: roster.id,
      detail: `Closed roster for ${roster.unit_name}`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Who is on now / my schedule
// ---------------------------------------------------------------------------

export const getWhoIsOnNow = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const tenantId = actor.tenantId;

    const now = new Date();
    const iso = now.toISOString();
    const [units, assignments, setting] = await Promise.all([
      db.Department.filter({ tenant_id: tenantId, status: "active" }, { sort: "name", limit: 100 }),
      db.RosterAssignment.filter(
        {
          tenant_id: tenantId,
          status: { $in: LIVE_SHIFT },
          start_at: { $lte: iso },
          end_at: { $gte: iso },
        },
        { limit: 300 },
      ),
      workforceSetting(db, tenantId),
    ]);

    const grace = Number(setting.on_duty_grace_minutes) || 60;
    const recent = asList(
      await db.RosterAssignment.filter(
        {
          tenant_id: tenantId,
          status: { $in: LIVE_SHIFT },
          end_at: { $gte: new Date(now.getTime() - grace * 60_000).toISOString(), $lt: iso },
        },
        { limit: 200 },
      ),
    );

    const unitList = asList(units);
    const decorate = (a) => ({
      ...a,
      unit_name: unitList.find((u) => u.id === a.unit_id)?.name || "Department",
      ends_in_minutes: Math.max(0, Math.round((new Date(a.end_at).getTime() - now.getTime()) / 60_000)),
    });

    const onDuty = asList(assignments).map(decorate);
    const groups = unitList.map((unit) => ({
      unit,
      people: onDuty.filter((a) => a.unit_id === unit.id),
    }));

    return {
      now: iso,
      units: groups,
      onDuty,
      endingSoon: [...recent.map(decorate), ...onDuty.filter((a) => a.ends_in_minutes <= 60)],
      onDutyAccess: !!setting.on_duty_access,
      myStaffId: actor.staff.id,
    };
  });

export const getMySchedule = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const tenantId = actor.tenantId;
    const me = actor.staff;
    const today = todayStr();

    const [assignments, rosters, leave, swaps, attendance, units, setting] = await Promise.all([
      db.RosterAssignment.filter(
        { tenant_id: tenantId, staff_id: me.id, date: { $gte: addDays(today, -14), $lte: addDays(today, 45) } },
        { sort: "date", limit: 200 },
      ),
      db.Roster.filter({ tenant_id: tenantId }, { limit: 60 }),
      db.LeaveRequest.filter({ tenant_id: tenantId, staff_id: me.id }, { sort: "-start_date", limit: 30 }),
      db.SwapRequest.filter({ tenant_id: tenantId, from_staff_id: me.id }, { sort: "-requested_at", limit: 30 }),
      db.AttendanceEvent.filter(
        { tenant_id: tenantId, staff_id: me.id, date: today },
        { sort: "-at", limit: 20 },
      ),
      db.Department.filter({ tenant_id: tenantId }, { sort: "name", limit: 100 }),
      workforceSetting(db, tenantId),
    ]);

    const rosterList = asList(rosters);
    const unitList = asList(units);
    const visible = asList(assignments)
      .filter((a) => {
        const roster = rosterList.find((r) => r.id === a.roster_id);
        return a.status !== "cancelled" && roster && ["published", "amended", "closed"].includes(roster.status);
      })
      .map((a) => ({
        ...a,
        unit_name: unitList.find((u) => u.id === a.unit_id)?.name || "Department",
        roster_status: rosterList.find((r) => r.id === a.roster_id)?.status || "",
      }));

    const clockedIn = asList(attendance).filter((e) => e.kind === "in").length;
    const lastEvent = asList(attendance)[0] || null;

    return {
      me: { id: me.id, full_name: me.full_name, role_label: me.role_label, grade: me.grade || "" },
      today,
      assignments: visible,
      upcoming: visible.filter((a) => a.date >= today),
      leave: asList(leave),
      swaps: asList(swaps),
      attendance: asList(attendance),
      clockState: clockedIn && lastEvent?.kind === "in" ? "in" : "out",
      units: unitList.map((u) => ({ id: u.id, name: u.name, code: u.code || "" })),
      clockMethod: setting.on_duty_access ? "on_duty" : "standard",
    };
  });