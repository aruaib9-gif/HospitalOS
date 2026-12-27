import "server-only";
// Leave and shift swaps: requested by staff, decided by the unit manager, and
// checked against the same licence and fatigue rules the roster uses.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, loadActor, writeAudit } from "@/server/hospital/access";
import { LIVE_SHIFT, bookedDuringLeave } from "@/server/hospital/availability";
import {
  addDays,
  datesBetween,
  fatigueWarnings,
  isLicensedFor,
  loadCredentialIndex,
  staffRoleMap,
  todayStr,
  workforceSetting,
} from "@/server/hospital/workforce";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const listWorkforceRequests = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const tenantId = actor.tenantId;
    const canApprove =
      actor.permissions.has("leave.approve") || actor.permissions.has("swap.approve");

    const [leave, swaps, units, staff] = await Promise.all([
      db.LeaveRequest.filter({ tenant_id: tenantId }, { sort: "-requested_at", limit: 200 }),
      db.SwapRequest.filter({ tenant_id: tenantId }, { sort: "-requested_at", limit: 200 }),
      db.Department.filter({ tenant_id: tenantId }, { limit: 100 }),
      db.StaffProfile.filter({ tenant_id: tenantId, is_active: true }, { limit: 300 }),
    ]);

    const unitList = asList(units);
    const visible = (row) => canApprove || row.staff_id === actor.staff.id || row.from_staff_id === actor.staff.id || row.to_staff_id === actor.staff.id;

    // A colleague's leave reason is never shown to anyone but the approver and
    // the person themselves.
    const shapeLeave = (row) => {
      const mine = row.staff_id === actor.staff.id;
      return {
        ...row,
        unit_name: unitList.find((u) => u.id === row.unit_id)?.name || "",
        reason: mine || canApprove ? row.reason || "" : "",
      };
    };

    return {
      leave: asList(leave).filter(visible).map(shapeLeave),
      swaps: asList(swaps).filter(visible),
      pendingLeave: asList(leave).filter((l) => l.status === "requested").length,
      pendingSwaps: asList(swaps).filter((s) => ["requested", "counterparty_agreed"].includes(s.status)).length,
      canApproveLeave: actor.permissions.has("leave.approve"),
      canApproveSwaps: actor.permissions.has("swap.approve"),
      myStaffId: actor.staff.id,
      units: unitList.map((u) => ({ id: u.id, name: u.name })),
      colleagues: asList(staff)
        .filter((p) => p.id !== actor.staff.id)
        .map((p) => ({ id: p.id, name: p.full_name })),
      today: todayStr(),
    };
  });

// The published shifts of one unit, without anyone's licence or leave data —
// what a colleague needs to propose a swap.
export const getColleagueShifts = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ unitId: z.string().min(1), from: dateStr.optional(), to: dateStr.optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const from = data.from || todayStr();
    const to = data.to || addDays(from, 28);

    const rows = asList(
      await db.RosterAssignment.filter(
        {
          tenant_id: actor.tenantId,
          unit_id: data.unitId,
          date: { $gte: from, $lte: to },
          status: { $in: ["published", "changed"] },
        },
        { sort: "date", limit: 400 },
      ),
    );

    return rows
      .filter((a) => a.staff_id !== actor.staff.id)
      .map((a) => ({
        id: a.id,
        date: a.date,
        shift_code: a.shift_code,
        shift_name: a.shift_name,
        staff_id: a.staff_id,
        staff_name: a.staff_name,
        staff_role: a.staff_role,
      }));
  });

// ---------------------------------------------------------------------------
// Leave
// ---------------------------------------------------------------------------

export const requestLeave = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      leaveType: z.enum(["annual", "sick", "maternity", "study", "compassionate", "other"]),
      startDate: dateStr,
      endDate: dateStr,
      reason: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    const me = actor.staff;
    if (data.endDate < data.startDate) {
      throw new AccessError("The end date must be on or after the start date.", "BAD_PERIOD", 400);
    }

    const existing = asList(
      await db.LeaveRequest.filter(
        { tenant_id: actor.tenantId, staff_id: me.id, status: { $in: ["requested", "approved"] } },
        { limit: 60 },
      ),
    );
    const overlap = existing.find((l) => l.start_date <= data.endDate && l.end_date >= data.startDate);
    if (overlap) {
      throw new AccessError(
        `That overlaps leave you already have (${overlap.start_date} to ${overlap.end_date}, ${overlap.status}).`,
        "OVERLAP",
        400,
      );
    }

    const saved = await db.LeaveRequest.create({
      tenant_id: actor.tenantId,
      branch_id: me.branch_id || "",
      staff_id: me.id,
      user_id: me.user_id,
      staff_name: me.full_name,
      staff_role: me.staff_role || "",
      unit_id: "",
      leave_type: data.leaveType,
      start_date: data.startDate,
      end_date: data.endDate,
      days: datesBetween(data.startDate, data.endDate).length,
      reason: data.reason || "",
      status: "requested",
      requested_at: new Date().toISOString(),
    });

    await writeAudit(db, me, {
      action: "create",
      resourceType: "LeaveRequest",
      resourceId: saved.id,
      detail: `${data.leaveType} leave requested ${data.startDate} to ${data.endDate}`,
    });
    return saved;
  });

export const decideLeave = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().min(1),
      decision: z.enum(["approved", "declined", "cancelled"]),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const request = await db.LeaveRequest.get(data.id).catch(() => null);
    if (!request) throw new AccessError("Leave request not found.", "NOT_FOUND", 404);

    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
    if (request.tenant_id !== actor.tenantId) throw new AccessError("Leave request not found.", "NOT_FOUND", 404);

    const self = request.staff_id === actor.staff.id;
    if (data.decision === "cancelled") {
      if (!self && !actor.permissions.has("leave.approve")) {
        throw new AccessError("You can only cancel your own leave.", "ROLE_DENIED");
      }
    } else if (!actor.permissions.has("leave.approve")) {
      throw new AccessError("Your role cannot approve leave.", "ROLE_DENIED");
    }

    const updated = await db.LeaveRequest.update(request.id, {
      status: data.decision,
      decided_by_id: actor.staff.user_id,
      decided_by_name: actor.staff.full_name,
      decided_at: new Date().toISOString(),
      decision_note: data.note || "",
    });

    await writeAudit(db, actor.staff, {
      action: "approve",
      resourceType: "LeaveRequest",
      resourceId: request.id,
      detail: `${data.decision} ${request.leave_type} leave for ${request.staff_name} (${request.start_date} to ${request.end_date})`,
    });
    if (data.decision !== "approved") return { ...updated, to_move: 0, shifts: 0 };

    // What the leave leaves behind: reception moves the patients, the head of
    // department covers the shifts.
    const from = request.start_date > todayStr() ? request.start_date : todayStr();
    const [booked, shifts] = await Promise.all([
      bookedDuringLeave(db, { tenantId: actor.tenantId, staffId: request.staff_id }),
      db.RosterAssignment.count({ tenant_id: actor.tenantId, staff_id: request.staff_id, date: { $gte: from, $lte: request.end_date }, status: { $in: LIVE_SHIFT } }),
    ]);
    return { ...updated, to_move: booked.length, shifts };
  });

// ---------------------------------------------------------------------------
// Swaps
// ---------------------------------------------------------------------------

export const requestSwap = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      assignmentId: z.string().min(1),
      targetAssignmentId: z.string().min(1),
      reason: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");

    const mine = await db.RosterAssignment.get(data.assignmentId).catch(() => null);
    const theirs = await db.RosterAssignment.get(data.targetAssignmentId).catch(() => null);
    if (!mine || !theirs || mine.tenant_id !== actor.tenantId || theirs.tenant_id !== actor.tenantId) {
      throw new AccessError("Shift not found.", "NOT_FOUND", 404);
    }
    if (mine.staff_id !== actor.staff.id) {
      throw new AccessError("You can only offer your own shift.", "ROLE_DENIED");
    }
    if (mine.unit_id !== theirs.unit_id) {
      throw new AccessError("A swap must be within the same department.", "BAD_UNIT", 400);
    }
    if (["cancelled", "absent"].includes(mine.status) || ["cancelled", "absent"].includes(theirs.status)) {
      throw new AccessError("That shift is no longer on the roster.", "BAD_STATE", 400);
    }

    const existing = asList(
      await db.SwapRequest.filter(
        { tenant_id: actor.tenantId, from_assignment_id: mine.id, status: { $in: ["requested", "counterparty_agreed"] } },
        { limit: 5 },
      ),
    );
    if (existing.length) {
      throw new AccessError("That shift already has a swap awaiting approval.", "DUPLICATE", 400);
    }

    const roster = await db.Roster.get(mine.roster_id).catch(() => null);
    const unit = await db.Department.get(mine.unit_id).catch(() => null);

    const saved = await db.SwapRequest.create({
      tenant_id: actor.tenantId,
      roster_id: mine.roster_id,
      unit_id: mine.unit_id,
      unit_name: unit?.name || roster?.unit_name || "",
      from_assignment_id: mine.id,
      from_staff_id: mine.staff_id,
      from_staff_name: mine.staff_name,
      from_date: mine.date,
      from_shift: `${mine.shift_code} ${mine.shift_name}`,
      to_assignment_id: theirs.id,
      to_staff_id: theirs.staff_id,
      to_staff_name: theirs.staff_name,
      to_date: theirs.date,
      to_shift: `${theirs.shift_code} ${theirs.shift_name}`,
      reason: data.reason || "",
      status: "requested",
      requested_at: new Date().toISOString(),
    });

    await writeAudit(db, actor.staff, {
      action: "create",
      resourceType: "SwapRequest",
      resourceId: saved.id,
      detail: `Swap proposed: ${mine.date} ${mine.shift_code} with ${theirs.staff_name} (${theirs.date} ${theirs.shift_code})`,
    });
    return saved;
  });

export const decideSwap = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().min(1),
      decision: z.enum(["approved", "declined", "cancelled"]),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");

    const swap = await db.SwapRequest.get(data.id).catch(() => null);
    if (!swap || swap.tenant_id !== actor.tenantId) throw new AccessError("Swap not found.", "NOT_FOUND", 404);

    const self = swap.from_staff_id === actor.staff.id;
    if (data.decision !== "approved" && !self && !actor.permissions.has("swap.approve")) {
      throw new AccessError("Your role cannot decide this swap.", "ROLE_DENIED");
    }
    if (data.decision === "approved" && !actor.permissions.has("swap.approve")) {
      throw new AccessError("Your role cannot approve a swap.", "ROLE_DENIED");
    }

    const [mine, theirs] = await Promise.all([
      db.RosterAssignment.get(swap.from_assignment_id).catch(() => null),
      db.RosterAssignment.get(swap.to_assignment_id).catch(() => null),
    ]);
    if (!mine || !theirs) throw new AccessError("One of the shifts no longer exists.", "BAD_STATE", 400);

    const checks = [];
    if (data.decision === "approved") {
      const unit = await db.Department.get(mine.unit_id).catch(() => null);
      const setting = await workforceSetting(db, actor.tenantId);
      const [a, b] = await Promise.all([
        db.StaffProfile.get(mine.staff_id).catch(() => null),
        db.StaffProfile.get(theirs.staff_id).catch(() => null),
      ]);
      const roles = await staffRoleMap(db, actor.tenantId);
      if (!a || !b) throw new AccessError("One of the staff records no longer exists.", "BAD_STATE", 400);
      const index = await loadCredentialIndex(db, actor.tenantId, [a.id, b.id].filter(Boolean));

      // Each person must be licensed on the date they would pick up.
      const licenceForA = await isLicensedFor(db, {
        staff: { ...a, staff_role: roles.get(a.id)?.role_key || "" },
        activity: "this shift",
        date: theirs.date,
        requiredCerts: (unit?.required_certifications || []).filter(Boolean),
        index,
        strict: true,
      });
      const licenceForB = await isLicensedFor(db, {
        staff: { ...b, staff_role: roles.get(b.id)?.role_key || "" },
        activity: "this shift",
        date: mine.date,
        requiredCerts: (unit?.required_certifications || []).filter(Boolean),
        index,
        strict: true,
      });

      if (!licenceForA.allowed) {
        throw new AccessError(`${a.full_name} cannot take ${theirs.date}: ${licenceForA.reason}`, "LICENCE_INVALID");
      }
      if (!licenceForB.allowed) {
        throw new AccessError(`${b.full_name} cannot take ${mine.date}: ${licenceForB.reason}`, "LICENCE_INVALID");
      }
      checks.push("Licence and department certification checked for both staff");

      // Neither may break the rest or hours rules by taking the other's shift.
      const nearby = asList(
        await db.RosterAssignment.filter(
          {
            tenant_id: actor.tenantId,
            staff_id: { $in: [mine.staff_id, theirs.staff_id] },
            date: { $gte: addDays(mine.date, -14), $lte: addDays(theirs.date, 14) },
          },
          { limit: 400 },
        ),
      ).filter((x) => ![mine.id, theirs.id].includes(x.id) && x.status !== "cancelled");

      const warnA = fatigueWarnings({
        existing: nearby.filter((x) => x.staff_id === mine.staff_id),
        candidate: { date: theirs.date, start_at: theirs.start_at, end_at: theirs.end_at, kind: theirs.kind, hours: theirs.hours },
        rules: setting,
      });
      const warnB = fatigueWarnings({
        existing: nearby.filter((x) => x.staff_id === theirs.staff_id),
        candidate: { date: mine.date, start_at: mine.start_at, end_at: mine.end_at, kind: mine.kind, hours: mine.hours },
        rules: setting,
      });
      if (warnA.length) throw new AccessError(`${a.full_name}: ${warnA[0]}`, "FATIGUE");
      if (warnB.length) throw new AccessError(`${b.full_name}: ${warnB[0]}`, "FATIGUE");
      checks.push("Rest, hours and consecutive-night rules checked");

      await db.RosterAssignment.update(mine.id, {
        staff_id: theirs.staff_id,
        user_id: theirs.user_id || "",
        staff_name: theirs.staff_name,
        staff_role: theirs.staff_role,
        grade: theirs.grade || "",
        status: "changed",
      });
      await db.RosterAssignment.update(theirs.id, {
        staff_id: mine.staff_id,
        user_id: mine.user_id || "",
        staff_name: mine.staff_name,
        staff_role: mine.staff_role,
        grade: mine.grade || "",
        status: "changed",
      });

      const roster = await db.Roster.get(swap.roster_id).catch(() => null);
      if (roster && roster.status !== "draft") {
        await db.Roster.update(roster.id, {
          status: "amended",
          version: (Number(roster.version) || 1) + 1,
        });
      }
    }

    const updated = await db.SwapRequest.update(swap.id, {
      status: data.decision,
      checks,
      decided_by_id: actor.staff.user_id,
      decided_by_name: actor.staff.full_name,
      decided_at: new Date().toISOString(),
      decision_note: data.note || "",
    });

    await writeAudit(db, actor.staff, {
      action: "approve",
      resourceType: "SwapRequest",
      resourceId: swap.id,
      detail: `${data.decision} swap ${swap.from_staff_name} ↔ ${swap.to_staff_name}${checks.length ? ` (${checks.join("; ")})` : ""}`,
    });

    return updated;
  });