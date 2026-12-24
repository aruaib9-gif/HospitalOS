import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { inviteUser } from "@/server/auth/users";
import { z } from "zod";
import {
  PLATFORM_TENANT,
  asList,
  authorize,
  ensureRbacSeed,
  writeAudit,
} from "@/server/hospital/access";
import { deriveStatus, ensurePlanSeed } from "@/lib/hospital/entitlement";

// Platform actions run as the platform profile, never the facility profile.
const platform = (db, user, action) =>
  authorize(db, user, { action, tenantId: PLATFORM_TENANT });

// Provisioning defaults. One row governs how every new facility is set up, so
// the operator changes it once instead of editing each facility afterwards.
const SETTING_KEY = "default";

const DEFAULT_SETTING = {
  key: SETTING_KEY,
  default_plan_key: "professional",
  trial_days: 30,
  require_mfa: true,
  idle_timeout_minutes: 15,
  auto_approve: false,
  support_email: "",
  support_phone: "",
  notes: "",
};

async function loadSetting(db) {
  try {
    const row = asList(
      await db.PlatformSetting.filter({ key: SETTING_KEY }, { limit: 1 }),
    )[0];
    return { ...DEFAULT_SETTING, ...(row || {}) };
  } catch {
    return { ...DEFAULT_SETTING };
  }
}

export const listTenants = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const tenants = asList(await db.Tenant.list({ sort: "-created_date", limit: 100 }));

    const staffCounts = {};
    const branchCounts = {};
    try {
      const staffRows = await db.StaffProfile.aggregate({ groupBy: "tenant_id" });
      for (const row of staffRows?.rows || []) staffCounts[row.tenant_id] = row.count;
      const branchRows = await db.Branch.aggregate({ groupBy: "tenant_id" });
      for (const row of branchRows?.rows || []) branchCounts[row.tenant_id] = row.count;
    } catch {
      // Counts are decorative; the tenant list still loads.
    }

    const planNames = {};
    const subsByTenant = {};
    try {
      for (const plan of asList(await db.Plan.list({ limit: 50 }))) {
        planNames[plan.key] = plan.name;
      }
      // Ascending, so the newest subscription for a facility wins.
      const subs = asList(await db.Subscription.list({ sort: "created_date", limit: 200 }));
      for (const sub of subs) subsByTenant[sub.tenant_id] = sub;
    } catch {
      // Subscription columns are decorative too.
    }

    return {
      items: tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        facility_type: t.facility_type,
        state: t.state,
        status: t.status,
        contact_name: t.contact_name || "",
        contact_email: t.contact_email || "",
        created_date: t.created_date,
        approved_at: t.approved_at || "",
        suspended_reason: t.suspended_reason || "",
        staff_count: staffCounts[t.id] || 0,
        branch_count: branchCounts[t.id] || 0,
        plan_key: subsByTenant[t.id]?.plan_key || "",
        plan_name: planNames[subsByTenant[t.id]?.plan_key] || "",
        require_mfa: t.require_mfa !== false,
        idle_timeout_minutes: t.idle_timeout_minutes ?? 15,
        mrn_prefix: t.mrn_prefix || "",
        notes: t.notes || "",
        subscription_status: subsByTenant[t.id] ? deriveStatus(subsByTenant[t.id]) : "unmanaged",
        period_end: subsByTenant[t.id]
          ? deriveStatus(subsByTenant[t.id]) === "trialing"
            ? subsByTenant[t.id].trial_until || ""
            : subsByTenant[t.id].current_period_end || ""
          : "",
      })),
    };
  });

export const createTenant = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      name: z.string().min(2).max(120),
      facility_type: z.enum([
        "private_hospital",
        "independent_clinic",
        "public_hospital",
        "corporate_health_centre",
      ]),
      state: z.string().max(60).optional(),
      address: z.string().max(160).optional(),
      phone: z.string().max(30).optional(),
      contact_name: z.string().max(80).optional(),
      contact_email: z.string().max(160).optional(),
      admin_email: z.string().min(5).max(160),
      admin_name: z.string().min(2).max(80),
      mrn_prefix: z.string().max(8).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "tenant.create");
    await ensureRbacSeed(db);
    await ensurePlanSeed(db);
    const setting = await loadSetting(db);

    const slug =
      data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || `facility-${Date.now().toString(36)}`;

    const prefix = (data.mrn_prefix || data.name.replace(/[^A-Za-z]/g, "").slice(0, 3) || "MRN").toUpperCase();

    const plans = asList(await db.Plan.list({ sort: "sort_order", limit: 50 }));
    const trialPlan =
      plans.find((p) => p.key === setting.default_plan_key) ||
      plans.find((p) => p.key === "professional") ||
      plans[0] ||
      null;
    const trialDays = Number(setting.trial_days || trialPlan?.trial_days || 30);
    const now = new Date().toISOString();

    const tenant = await db.Tenant.create({
      name: data.name,
      slug,
      facility_type: data.facility_type,
      state: data.state || "",
      address: data.address || "",
      phone: data.phone || "",
      contact_name: data.contact_name || data.admin_name,
      contact_email: data.contact_email || data.admin_email,
      mrn_prefix: prefix,
      mrn_seq: 1,
      // Provisioning defaults come from the platform settings, so the operator
      // changes how new facilities start in one place.
      status: setting.auto_approve ? "active" : "pending",
      modules: trialPlan?.modules || ["opd", "emr", "lab", "pharmacy", "records", "audit"],
      require_mfa: setting.require_mfa !== false,
      idle_timeout_minutes: Number(setting.idle_timeout_minutes) || 15,
      approved_by_name: setting.auto_approve ? "Auto-approved (platform policy)" : "",
      approved_at: setting.auto_approve ? now : "",
    });

    const branch = await db.Branch.create({
      tenant_id: tenant.id,
      name: "Main",
      code: "MAIN",
      state: data.state || "",
      phone: data.phone || "",
      is_primary: true,
      status: "active",
    });

    const adminEmail = data.admin_email.trim().toLowerCase();
    const profile = await db.StaffProfile.create({
      tenant_id: tenant.id,
      user_email: adminEmail,
      full_name: data.admin_name,
      primary_branch_id: branch.id,
      status: "invited",
      is_active: true,
    });

    await db.UserRoleAssignment.create({
      tenant_id: tenant.id,
      staff_id: profile.id,
      role_key: "hospital_admin",
      branch_id: "",
      is_active: true,
      assigned_by_id: context.user.id,
      assigned_by_name: actor.staff.full_name,
      assigned_at: new Date().toISOString(),
    });

    // A new facility starts on a trial so it can be configured before payment.
    const trialEnd = new Date(Date.now() + trialDays * 86_400_000);

    await db.Subscription.create({
      tenant_id: tenant.id,
      plan_key: trialPlan?.key || "professional",
      status: "trialing",
      started_at: now,
      trial_until: trialEnd.toISOString(),
      current_period_start: now,
      current_period_end: trialEnd.toISOString(),
      grace_until: new Date(trialEnd.getTime() + 7 * 86_400_000).toISOString(),
      add_on_modules: [],
      price_kobo: trialPlan?.price_kobo || 0,
      currency: trialPlan?.currency || "NGN",
      notes: "Trial created with the facility",
      updated_by_name: actor.staff.full_name,
      updated_at: now,
    });

    try {
      await inviteUser(adminEmail);
    } catch {
      // They may already have an account; the invite record still claims on sign-in.
    }

    await writeAudit(db, actor, {
      action: "create",
      resourceType: "Tenant",
      resourceId: tenant.id,
      detail: `Facility "${tenant.name}" registered; first hospital admin ${adminEmail} invited`,
    });

    return { tenant, branch };
  });

export const approveTenant = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ tenantId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "tenant.approve");

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const updated = await db.Tenant.update(tenant.id, {
      status: "active",
      approved_by_id: context.user.id,
      approved_by_name: actor.staff.full_name,
      approved_at: new Date().toISOString(),
    });

    await writeAudit(db, actor, {
      action: "approve",
      tenantId: tenant.id,
      resourceType: "Tenant",
      resourceId: tenant.id,
      detail: `Facility "${tenant.name}" approved`,
    });

    return updated;
  });

export const setTenantStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tenantId: z.string().min(1),
      status: z.enum(["active", "suspended", "closed"]),
      reason: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "tenant.suspend");

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const patch = { status: data.status };
    if (data.status === "suspended") {
      patch.suspended_reason = data.reason || "Suspended by the platform operator";
      patch.suspended_at = new Date().toISOString();
    }
    if (data.status === "active") {
      patch.suspended_reason = "";
      patch.suspended_at = "";
    }

    const updated = await db.Tenant.update(tenant.id, patch);

    await writeAudit(db, actor, {
      action: data.status === "active" ? "reactivate" : data.status === "closed" ? "close" : "suspend",
      tenantId: tenant.id,
      resourceType: "Tenant",
      resourceId: tenant.id,
      detail: `${tenant.name} set to ${data.status}${data.reason ? `: ${data.reason}` : ""}`,
    });

    return updated;
  });

export const platformHealth = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const tenants = asList(await db.Tenant.list({ limit: 200 }));
    const byStatus = { pending: 0, active: 0, suspended: 0, closed: 0 };
    for (const t of tenants) byStatus[t.status] = (byStatus[t.status] || 0) + 1;

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recentDenials = await db.AuditEvent.count({
      outcome: "denied",
      created_date: { $gte: since },
    });

    return {
      tenants: tenants.length,
      byStatus,
      recentDenials,
      awaitingApproval: byStatus.pending,
    };
  });

// ---------------------------------------------------------------------------
// Superadmin overview — commercial and provisioning state only, no patient data
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
const OPERATOR_RESOURCES = new Set(["Tenant", "Subscription", "Plan", "Module", "PlatformSetting"]);
const ATTENTION_ORDER = { approval: 0, billing: 1, trial: 2, suspended: 3 };

export const platformDashboard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const [tenants, subs, plans, staffAgg, branchAgg, auditRows] = await Promise.all([
      db.Tenant.list({ sort: "name", limit: 500 }).then(asList).catch(() => []),
      db.Subscription.list({ sort: "-created_date", limit: 500 }).then(asList).catch(() => []),
      db.Plan.list({ sort: "sort_order", limit: 50 }).then(asList).catch(() => []),
      db.StaffProfile.aggregate({ groupBy: "tenant_id" }).catch(() => null),
      db.Branch.aggregate({ groupBy: "tenant_id" }).catch(() => null),
      db.AuditEvent.list({ sort: "-created_date", limit: 40 }).then(asList).catch(() => []),
    ]);

    const now = Date.now();
    const planMap = new Map(plans.map((p) => [p.key, p]));
    const tenantById = new Map(tenants.map((t) => [t.id, t]));
    const latest = new Map();
    for (const sub of subs) if (!latest.has(sub.tenant_id)) latest.set(sub.tenant_id, sub);

    const byStatus = { pending: 0, active: 0, suspended: 0, closed: 0 };
    for (const t of tenants) byStatus[t.status] = (byStatus[t.status] || 0) + 1;

    const attention = [];
    for (const t of tenants) {
      if (t.status === "pending") {
        attention.push({
          id: `approval-${t.id}`,
          kind: "approval",
          name: t.name,
          detail: "Registered and awaiting approval before its staff can sign in",
        });
      }
      if (t.status === "suspended") {
        attention.push({
          id: `suspended-${t.id}`,
          kind: "suspended",
          name: t.name,
          detail: t.suspended_reason || "Suspended by the platform operator",
        });
      }
    }

    let mrr = 0;
    let paying = 0;
    let trialing = 0;
    let restricted = 0;
    let pastDue = 0;

    for (const [tenantId, sub] of latest) {
      const tenant = tenantById.get(tenantId);
      if (!tenant || tenant.status === "closed") continue;
      const status = deriveStatus(sub, now);
      const plan = planMap.get(sub.plan_key);

      if (status === "restricted" || status === "suspended" || status === "cancelled") {
        restricted += 1;
        attention.push({
          id: `billing-${tenantId}`,
          kind: "billing",
          name: tenant.name,
          detail: `Subscription ${status} — history stays readable, new clinical work is blocked`,
        });
        continue;
      }
      if (status === "past_due" || status === "grace") {
        pastDue += 1;
        attention.push({
          id: `billing-${tenantId}`,
          kind: "billing",
          name: tenant.name,
          detail:
            status === "grace"
              ? "Inside the grace period — renew before new clinical work is blocked"
              : "Payment overdue — everything still works for now",
        });
      }
      if (status === "trialing") {
        trialing += 1;
        const endsAt = sub.trial_until ? new Date(sub.trial_until).getTime() : 0;
        const days = endsAt ? Math.ceil((endsAt - now) / DAY) : null;
        if (days !== null && days <= 7) {
          attention.push({
            id: `trial-${tenantId}`,
            kind: "trial",
            name: tenant.name,
            detail: days <= 0 ? "Trial has ended" : `Trial ends in ${days} day${days === 1 ? "" : "s"}`,
          });
        }
        continue;
      }

      const amount = Number(sub.price_kobo || plan?.price_kobo || 0);
      mrr += plan?.billing_period === "annual" ? Math.round(amount / 12) : amount;
      paying += 1;
    }

    attention.sort(
      (a, b) => (ATTENTION_ORDER[a.kind] ?? 9) - (ATTENTION_ORDER[b.kind] ?? 9),
    );

    const staffTotal = (staffAgg?.rows || []).reduce((n, r) => n + (r.count || 0), 0);
    const branchTotal = (branchAgg?.rows || []).reduce((n, r) => n + (r.count || 0), 0);

    const activity = auditRows
      .filter((e) => OPERATOR_RESOURCES.has(e.resource_type))
      .slice(0, 8)
      .map((e) => ({
        id: e.id,
        actor_name: e.actor_name || "System",
        action: e.action,
        detail: e.detail || `${e.action} ${e.resource_type}`,
        at: e.created_date,
      }));

    return {
      counts: {
        facilities: tenants.length,
        active: byStatus.active,
        pending: byStatus.pending,
        suspended: byStatus.suspended,
        closed: byStatus.closed,
        staff: staffTotal,
        branches: branchTotal,
      },
      money: { mrr, paying, trialing, restricted, pastDue },
      attention: attention.slice(0, 12),
      activity,
    };
  });

export const getPlatformSetting = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const setting = await loadSetting(db);
    const plans = asList(await db.Plan.list({ sort: "sort_order", limit: 50 })).map((p) => ({
      key: p.key,
      name: p.name,
      trial_days: p.trial_days || 30,
    }));

    return { setting, plans };
  });

export const savePlatformSetting = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      default_plan_key: z.string().min(1).max(40),
      trial_days: z.number().int().min(0).max(365),
      require_mfa: z.boolean(),
      idle_timeout_minutes: z.number().int().min(5).max(120),
      auto_approve: z.boolean(),
      support_email: z.string().max(160).optional(),
      support_phone: z.string().max(40).optional(),
      notes: z.string().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "tenant.configure");

    const plan = asList(
      await db.Plan.filter({ key: data.default_plan_key }, { limit: 1 }),
    )[0];
    if (!plan) throw Object.assign(new Error("That plan does not exist."), { status: 400 });

    const patch = {
      key: SETTING_KEY,
      default_plan_key: data.default_plan_key,
      trial_days: data.trial_days,
      require_mfa: data.require_mfa,
      idle_timeout_minutes: data.idle_timeout_minutes,
      auto_approve: data.auto_approve,
      support_email: data.support_email || "",
      support_phone: data.support_phone || "",
      notes: data.notes || "",
      updated_by_id: context.user.id,
      updated_by_name: actor.staff.full_name,
      updated_at: new Date().toISOString(),
    };

    const existing = asList(
      await db.PlatformSetting.filter({ key: SETTING_KEY }, { limit: 1 }),
    )[0];

    const saved = existing
      ? await db.PlatformSetting.update(existing.id, patch)
      : await db.PlatformSetting.create(patch);

    await writeAudit(db, actor, {
      action: "settings_update",
      resourceType: "PlatformSetting",
      resourceId: saved.id,
      detail: `New facilities start on ${plan.name}, ${data.trial_days}-day trial, MFA ${
        data.require_mfa ? "required" : "optional"
      }, ${data.auto_approve ? "auto-approved" : "approved by the operator"}`,
    });

    return saved;
  });

export const updateTenantSetup = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tenantId: z.string().min(1),
      require_mfa: z.boolean(),
      idle_timeout_minutes: z.number().int().min(5).max(120),
      mrn_prefix: z.string().min(1).max(8),
      contact_name: z.string().max(80).optional(),
      contact_email: z.string().max(160).optional(),
      notes: z.string().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "tenant.configure");

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const updated = await db.Tenant.update(tenant.id, {
      require_mfa: data.require_mfa,
      idle_timeout_minutes: data.idle_timeout_minutes,
      mrn_prefix: data.mrn_prefix.toUpperCase(),
      contact_name: data.contact_name || "",
      contact_email: data.contact_email || "",
      notes: data.notes || "",
    });

    await writeAudit(db, actor, {
      action: "settings_update",
      tenantId: tenant.id,
      resourceType: "Tenant",
      resourceId: tenant.id,
      detail: `Facility setup updated: MFA ${data.require_mfa ? "required" : "optional"}, idle timeout ${
        data.idle_timeout_minutes
      } min, MRN prefix ${data.mrn_prefix.toUpperCase()}`,
    });

    return updated;
  });