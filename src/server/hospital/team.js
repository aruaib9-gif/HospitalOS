import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { inviteUser } from "@/server/auth/users";
import { z } from "zod";
import { asList, authorize, writeAudit } from "@/server/hospital/access";
import { ASSIGNABLE_ROLES, ROLE_KEYS } from "@/lib/hospital/rbac";

const roleKey = z.enum(ROLE_KEYS.filter((k) => k !== "platform_super_admin"));

async function staffOr404(db, staffId, tenantId) {
  const staff = await db.StaffProfile.get(staffId).catch(() => null);
  if (!staff || staff.tenant_id !== tenantId) {
    throw Object.assign(new Error("Staff member not found."), { status: 404 });
  }
  return staff;
}

export const getTeam = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.invite" });

    const [profiles, assignments, branches, departments] = await Promise.all([
      db.StaffProfile.filter({ tenant_id: staff.tenant_id }, { sort: "full_name", limit: 200 }),
      db.UserRoleAssignment.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { limit: 400 },
      ),
      db.Branch.filter({ tenant_id: staff.tenant_id }, { limit: 50 }),
      db.Department.filter({ tenant_id: staff.tenant_id }, { limit: 100 }),
    ]);

    const branchList = asList(branches);
    const deptList = asList(departments);

    return {
      staff: asList(profiles).map((p) => ({
        id: p.id,
        full_name: p.full_name,
        user_email: p.user_email,
        phone: p.phone || "",
        status: p.status,
        is_active: !!p.is_active,
        user_id: p.user_id || "",
        primary_branch_id: p.primary_branch_id || "",
        department_id: p.home_unit_id || "",
        professional_body: p.professional_body || "",
        licence_number: p.licence_number || "",
        licence_expiry: p.licence_expiry || "",
        last_sign_in_at: p.last_sign_in_at || "",
        mfa_enrolled_at: p.mfa_enrolled_at || "",
        assignments: asList(assignments)
          .filter((a) => a.staff_id === p.id)
          .map((a) => ({
            id: a.id,
            role_key: a.role_key,
            branch_id: a.branch_id || "",
            branch_name: branchList.find((b) => b.id === a.branch_id)?.name || "All branches",
            department_id: a.department_id || "",
            department_name: deptList.find((d) => d.id === a.department_id)?.name || "",
            valid_to: a.valid_to || "",
          })),
      })),
      branches: branchList.map((b) => ({ id: b.id, name: b.name })),
      departments: deptList.filter((d) => d.status !== "inactive").map((d) => ({ id: d.id, name: d.name })),
      roles: ASSIGNABLE_ROLES.map((r) => ({ key: r.key, name: r.name, is_clinical: r.is_clinical })),
    };
  });

export const inviteStaff = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      email: z.string().min(5).max(160).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address"),
      full_name: z.string().min(2).max(80),
      phone: z.string().max(30).optional(),
      role_key: roleKey,
      branch_id: z.string().max(60).optional(),
      department_id: z.string().max(60).optional(),
      professional_body: z.string().max(60).optional(),
      licence_number: z.string().max(60).optional(),
      licence_expiry: z.string().max(20).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, entitlement } = await authorize(db, context.user, { action: "staff.invite" });

    if (data.role_key === "hospital_admin" || data.role_key === "privacy_officer") {
      await authorize(db, context.user, { action: "staff.role.assign" });
    }

    const email = data.email.trim().toLowerCase();
    const existing = asList(
      await db.StaffProfile.filter(
        { tenant_id: staff.tenant_id, user_email: email },
        { limit: 1 },
      ),
    );
    if (existing.length) {
      throw Object.assign(new Error("That email is already on your staff list."), { status: 400 });
    }

    // The plan's staff cap is enforced here, not only shown in the UI.
    const staffLimit = entitlement?.limits?.staff;
    if (staffLimit) {
      const count = await db.StaffProfile.count({
        tenant_id: staff.tenant_id,
        is_active: true,
      });
      if (count >= staffLimit) {
        throw Object.assign(
          new Error(
            `Your plan allows ${staffLimit} staff accounts. Upgrade the plan on the Subscription page to add more; existing accounts keep working.`,
          ),
          { status: 400 },
        );
      }
    }

    const profile = await db.StaffProfile.create({
      tenant_id: staff.tenant_id,
      user_email: email,
      full_name: data.full_name.trim(),
      phone: data.phone || "",
      primary_branch_id: data.branch_id || "",
      home_unit_id: data.department_id || "",
      professional_body: data.professional_body || "",
      licence_number: data.licence_number || "",
      licence_expiry: data.licence_expiry || "",
      status: "invited",
      is_active: true,
    });

    await db.UserRoleAssignment.create({
      tenant_id: staff.tenant_id,
      staff_id: profile.id,
      role_key: data.role_key,
      branch_id: data.branch_id || "",
      department_id: data.department_id || "",
      is_active: true,
      assigned_by_id: context.user.id,
      assigned_by_name: staff.full_name,
      assigned_at: new Date().toISOString(),
    });

    try {
      await inviteUser(email);
    } catch {
      // Existing account: the invite record still claims on next sign-in.
    }

    await writeAudit(db, staff, {
      action: "invite",
      resourceType: "StaffProfile",
      resourceId: profile.id,
      detail: `Invited ${email} as ${data.role_key}`,
    });

    return profile;
  });

export const assignRole = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      staff_id: z.string().min(1),
      role_key: roleKey,
      branch_id: z.string().max(60).optional(),
      department_id: z.string().max(60).optional(),
      valid_to: z.string().max(30).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.role.assign" });
    const target = await staffOr404(db, data.staff_id, staff.tenant_id);

    const existing = asList(
      await db.UserRoleAssignment.filter(
        { tenant_id: staff.tenant_id, staff_id: target.id, is_active: true },
        { limit: 40 },
      ),
    );
    const duplicate = existing.find(
      (a) => a.role_key === data.role_key && (a.branch_id || "") === (data.branch_id || ""),
    );
    if (duplicate) {
      throw Object.assign(new Error("That role is already assigned for that branch."), { status: 400 });
    }

    const assignment = await db.UserRoleAssignment.create({
      tenant_id: staff.tenant_id,
      staff_id: target.id,
      user_id: target.user_id || "",
      role_key: data.role_key,
      branch_id: data.branch_id || "",
      department_id: data.department_id || "",
      valid_from: new Date().toISOString(),
      valid_to: data.valid_to || "",
      is_active: true,
      assigned_by_id: context.user.id,
      assigned_by_name: staff.full_name,
      assigned_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "assign_role",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `${data.role_key} assigned to ${target.full_name}${data.branch_id ? "" : " (all branches)"}`,
    });

    return assignment;
  });

export const revokeAssignment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ assignmentId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.role.assign" });

    const assignment = await db.UserRoleAssignment.get(data.assignmentId).catch(() => null);
    if (!assignment || assignment.tenant_id !== staff.tenant_id) {
      throw Object.assign(new Error("Assignment not found."), { status: 404 });
    }

    const updated = await db.UserRoleAssignment.update(assignment.id, {
      is_active: false,
      valid_to: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "assign_role",
      resourceType: "StaffProfile",
      resourceId: assignment.staff_id,
      detail: `${assignment.role_key} revoked`,
    });

    return updated;
  });

export const updateStaff = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      staff_id: z.string().min(1),
      full_name: z.string().min(2).max(80).optional(),
      phone: z.string().max(30).optional(),
      professional_body: z.string().max(60).optional(),
      licence_number: z.string().max(60).optional(),
      licence_expiry: z.string().max(20).optional(),
      primary_branch_id: z.string().max(60).optional(),
      home_unit_id: z.string().max(60).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.role.assign" });
    const target = await staffOr404(db, data.staff_id, staff.tenant_id);

    if (data.home_unit_id) {
      const department = await db.Department.get(data.home_unit_id).catch(() => null);
      if (!department || department.tenant_id !== staff.tenant_id) throw Object.assign(new Error("Department not found."), { status: 404 });
    }

    const patch = {};
    for (const key of ["full_name", "phone", "professional_body", "licence_number", "licence_expiry", "primary_branch_id", "home_unit_id"]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }

    const updated = await db.StaffProfile.update(target.id, patch);
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `Staff record updated: ${Object.keys(patch).join(", ")}`,
    });
    return updated;
  });

export const deactivateStaff = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ staff_id: z.string().min(1), reason: z.string().max(200).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.deactivate" });
    const target = await staffOr404(db, data.staff_id, staff.tenant_id);

    if (target.id === staff.id) {
      throw Object.assign(new Error("You cannot deactivate your own account."), { status: 400 });
    }

    const now = new Date().toISOString();
    const updated = await db.StaffProfile.update(target.id, {
      is_active: false,
      status: "deactivated",
      sessions_revoked_at: now,
      notes: data.reason || "",
    });

    if (target.user_id) {
      await db.Session.updateMany(
        { user_id: target.user_id, status: "active" },
        { $set: { status: "revoked", revoked_at: now, revoked_reason: "Staff deactivated" } },
      );
    }

    await writeAudit(db, staff, {
      action: "session_revoked",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `Deactivated ${target.full_name}; sessions revoked${data.reason ? `: ${data.reason}` : ""}`,
    });

    return updated;
  });

export const reactivateStaff = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ staff_id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.deactivate" });
    const target = await staffOr404(db, data.staff_id, staff.tenant_id);

    const updated = await db.StaffProfile.update(target.id, {
      is_active: true,
      status: "active",
      locked_until: "",
      failed_attempts: 0,
    });

    await writeAudit(db, staff, {
      action: "reactivate",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `Reactivated ${target.full_name}`,
    });

    return updated;
  });