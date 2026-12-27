import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { asList, authorize, loadActor, writeAudit } from "@/server/hospital/access";

export const getOrg = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "branch.manage" });

    const [branches, departments] = await Promise.all([
      db.Branch.filter({ tenant_id: staff.tenant_id }, { sort: "created_date", limit: 50 }),
      db.Department.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 100 }),
    ]);

    return {
      branches: asList(branches),
      departments: asList(departments),
      settings: {
        name: tenant.name,
        state: tenant.state || "",
        address: tenant.address || "",
        phone: tenant.phone || "",
        mrn_prefix: tenant.mrn_prefix || "MRN",
        require_mfa: !!tenant.require_mfa,
        mfa_grace_days: Number(tenant.mfa_grace_days ?? 7),
        idle_timeout_minutes: tenant.idle_timeout_minutes || 15,
        absolute_session_hours: Number(tenant.absolute_session_hours) || 12,
        lockout_attempts: Number(tenant.lockout_attempts) || 5,
        lockout_minutes: Number(tenant.lockout_minutes) || 15,
        lab_pay_before_service: !!tenant.lab_pay_before_service,
        lab_second_person_validation: tenant.lab_second_person_validation !== false,
        critical_escalation_minutes: Number(tenant.critical_escalation_minutes) || 30,
        status: tenant.status,
        timezone: tenant.timezone || "Africa/Lagos",
      },
    };
  });

export const saveBranch = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      code: z.string().min(2).max(12),
      address: z.string().max(160).optional(),
      state: z.string().max(60).optional(),
      phone: z.string().max(30).optional(),
      status: z.enum(["active", "inactive"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, entitlement } = await authorize(db, context.user, { action: "branch.manage" });

    const payload = {
      tenant_id: staff.tenant_id,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      address: data.address || "",
      state: data.state || "",
      phone: data.phone || "",
      status: data.status || "active",
    };

    if (data.id) {
      const existing = await db.Branch.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw Object.assign(new Error("Branch not found."), { status: 404 });
      }
      const updated = await db.Branch.update(existing.id, payload);
      await writeAudit(db, staff, {
        action: "branch_create",
        branchId: existing.id,
        resourceType: "Branch",
        resourceId: existing.id,
        detail: `Branch "${payload.name}" updated`,
      });
      return updated;
    }

    // The plan's branch cap is enforced here, not only shown in the UI.
    const branchLimit = entitlement?.limits?.branches;
    if (branchLimit) {
      const count = await db.Branch.count({ tenant_id: staff.tenant_id, status: "active" });
      if (count >= branchLimit) {
        throw Object.assign(
          new Error(
            `Your plan allows ${branchLimit} branch${branchLimit === 1 ? "" : "es"}. Upgrade the plan on the Subscription page to add more.`,
          ),
          { status: 400 },
        );
      }
    }

    const created = await db.Branch.create(payload);
    await writeAudit(db, staff, {
      action: "branch_create",
      branchId: created.id,
      resourceType: "Branch",
      resourceId: created.id,
      detail: `Branch "${payload.name}" created`,
    });
    return created;
  });

export const saveDepartment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      code: z.string().min(2).max(12),
      branch_id: z.string().optional(),
      kind: z.enum(["clinical", "diagnostic", "pharmacy", "administrative"]).optional(),
      status: z.enum(["active", "inactive"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "department.manage" });

    const payload = {
      tenant_id: staff.tenant_id,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      branch_id: data.branch_id || "",
      kind: data.kind || "clinical",
      status: data.status || "active",
    };

    const all = asList(await db.Department.filter({ tenant_id: staff.tenant_id }, { limit: 200 })).filter((d) => d.id !== data.id);
    const twin = all.find((d) => d.code === payload.code || d.name.trim().toLowerCase() === payload.name.toLowerCase());
    if (twin) {
      throw Object.assign(new Error(`${twin.name} (${twin.code}) already uses that name or code.`), { status: 409 });
    }
    if (data.id && payload.status === "inactive" && (await db.Clinic.count({ tenant_id: staff.tenant_id, department_id: data.id, status: "active" }))) {
      throw Object.assign(new Error("A clinic still belongs to this department. Move or close the clinic first."), { status: 400 });
    }

    if (data.id) {
      const existing = await db.Department.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw Object.assign(new Error("Department not found."), { status: 404 });
      }
      const updated = await db.Department.update(existing.id, payload);
      if (existing.name !== payload.name) {
        // These keep the name beside the link, so it follows the rename.
        const named = { tenant_id: staff.tenant_id, unit_id: existing.id };
        await Promise.all([
          db.Roster.updateMany(named, { $set: { unit_name: payload.name } }),
          db.ShiftTemplate.updateMany(named, { $set: { unit_name: payload.name } }),
          db.Clinic.updateMany({ tenant_id: staff.tenant_id, department_id: existing.id }, { $set: { department: payload.name } }),
        ]);
      }
      await writeAudit(db, staff, {
        action: "department_create",
        resourceType: "Department",
        resourceId: existing.id,
        detail: `Department "${payload.name}" updated`,
      });
      return updated;
    }

    const created = await db.Department.create(payload);
    await writeAudit(db, staff, {
      action: "department_create",
      resourceType: "Department",
      resourceId: created.id,
      detail: `Department "${payload.name}" created`,
    });
    return created;
  });

export const saveSettings = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      name: z.string().min(2).max(120).optional(),
      address: z.string().max(160).optional(),
      phone: z.string().max(30).optional(),
      mrn_prefix: z.string().min(2).max(8).optional(),
      require_mfa: z.boolean().optional(),
      mfa_grace_days: z.number().min(0).max(30).optional(),
      idle_timeout_minutes: z.number().min(5).max(60).optional(),
      absolute_session_hours: z.number().min(1).max(24).optional(),
      lockout_attempts: z.number().min(3).max(10).optional(),
      lockout_minutes: z.number().min(5).max(120).optional(),
      lab_pay_before_service: z.boolean().optional(),
      lab_second_person_validation: z.boolean().optional(),
      critical_escalation_minutes: z.number().min(5).max(240).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "settings.update" });

    const patch = {};
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.address !== undefined) patch.address = data.address;
    if (data.phone !== undefined) patch.phone = data.phone;
    if (data.mrn_prefix !== undefined) patch.mrn_prefix = data.mrn_prefix.trim().toUpperCase();
    if (data.require_mfa !== undefined) patch.require_mfa = data.require_mfa;
    if (data.mfa_grace_days !== undefined) patch.mfa_grace_days = data.mfa_grace_days;
    if (data.idle_timeout_minutes !== undefined) patch.idle_timeout_minutes = data.idle_timeout_minutes;
    if (data.absolute_session_hours !== undefined) {
      patch.absolute_session_hours = data.absolute_session_hours;
    }
    if (data.lockout_attempts !== undefined) patch.lockout_attempts = data.lockout_attempts;
    if (data.lockout_minutes !== undefined) patch.lockout_minutes = data.lockout_minutes;
    if (data.lab_pay_before_service !== undefined) {
      patch.lab_pay_before_service = data.lab_pay_before_service;
    }
    if (data.lab_second_person_validation !== undefined) {
      patch.lab_second_person_validation = data.lab_second_person_validation;
    }
    if (data.critical_escalation_minutes !== undefined) {
      patch.critical_escalation_minutes = data.critical_escalation_minutes;
    }

    const updated = await db.Tenant.update(tenant.id, patch);

    await writeAudit(db, staff, {
      action: "settings_update",
      resourceType: "Tenant",
      resourceId: tenant.id,
      detail: `Facility policy updated: ${Object.keys(patch).join(", ")}`,
    });

    return updated;
  });

// Records on the staff profile that the account has an authenticator app enrolled. The
// account's own MFA settings (/mfa) enforce the second factor at sign-in; this only
// accepts the claim when the account really has one.
export const attestMfa = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) throw Object.assign(new Error("Not a staff account."), { status: 403 });
    if (!context.user.mfa_enabled) {
      throw Object.assign(new Error("Set up an authenticator app first, then confirm here."), {
        status: 409,
        code: "MFA_NOT_ENABLED",
      });
    }
    const { staff } = actor;
    const updated = await db.StaffProfile.update(staff.id, {
      mfa_enrolled_at: new Date().toISOString(),
    });
    await writeAudit(db, staff, {
      action: "mfa_enroll",
      resourceType: "StaffProfile",
      resourceId: staff.id,
      detail: "MFA enrolment attested",
    });
    return { ok: true, mfa_enrolled_at: updated.mfa_enrolled_at };
  });