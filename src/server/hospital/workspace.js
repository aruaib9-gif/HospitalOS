import "server-only";
import { defineAction, requireUser } from "@/server/action";
import {
  MFA_MANDATORY_ROLES,
  asList,
  loadActor,
  mfaWithheld,
} from "@/server/hospital/access";
import { resolveEntitlement } from "@/lib/hospital/entitlement";

export const getWorkspace = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);

    if (!actor) {
      return {
        provisioned: false,
        user: { full_name: context.user.full_name || "", email: context.user.email || "" },
      };
    }

    const { staff, tenant, permissions, roles, branchIds, isPlatformAdmin } = actor;

    let branches = [];
    if (tenant) {
      const all = asList(
        await db.Branch.filter({ tenant_id: tenant.id, status: "active" }, { limit: 50 }),
      );
      branches = branchIds ? all.filter((b) => branchIds.includes(b.id)) : all;
    }

    let pendingReviews = 0;
    if (tenant && permissions.has("breakglass.review")) {
      pendingReviews = await db.BreakGlassEvent.count({
        tenant_id: tenant.id,
        review_status: "pending",
      });
    }

    const entitlement = tenant ? await resolveEntitlement(db, tenant) : null;
    // What this session may reach until MFA enrolment is attested. Computed by
    // the same function the server gate uses, so the screen and the API never
    // disagree about who is blocked.
    const withheld = tenant ? mfaWithheld(tenant, actor, ["emr.view"]) : null;

    return {
      provisioned: true,
      isPlatformAdmin,
      mfa: {
        withheld: !!withheld,
        message: withheld || "",
        enrolled_at: staff.mfa_enrolled_at || "",
        grace_days: Number(tenant?.mfa_grace_days ?? 7),
        mandatory_role: MFA_MANDATORY_ROLES.has(staff.staff_role),
        policy_required: !!tenant?.require_mfa,
      },
      hasFacility: !!tenant,
      user: { full_name: staff.full_name, email: staff.user_email },
      staff: {
        id: staff.id,
        full_name: staff.full_name,
        role_label: staff.role_label,
        staff_role: staff.staff_role,
        licence_number: staff.licence_number,
        licence_expiry: staff.licence_expiry,
        professional_body: staff.professional_body,
        mfa_enrolled_at: staff.mfa_enrolled_at,
        status: staff.status,
      },
      tenant: tenant
        ? {
            id: tenant.id,
            name: tenant.name,
            facility_type: tenant.facility_type,
            status: tenant.status,
            timezone: tenant.timezone || "Africa/Lagos",
            currency: tenant.currency || "NGN",
            modules: entitlement ? entitlement.modules : tenant.modules || [],
            require_mfa: !!tenant.require_mfa,
            idle_timeout_minutes: tenant.idle_timeout_minutes || 15,
            absolute_session_hours: Number(tenant.absolute_session_hours) || 12,
            mrn_prefix: tenant.mrn_prefix || "MRN",
          }
        : null,
      branches: branches.map((b) => ({ id: b.id, name: b.name, code: b.code, is_primary: !!b.is_primary })),
      roles: roles.map((r) => ({ key: r.key, name: r.name })),
      permissions: [...permissions],
      profiles: actor.profiles,
      pending_reviews: pendingReviews,
      entitlement: entitlement
        ? {
            managed: entitlement.managed,
            status: entitlement.status,
            plan_name: entitlement.planName,
            modules: entitlement.modules,
            allows_writes: entitlement.allowsWrites,
            read_only: entitlement.readOnly,
            days_remaining: entitlement.daysRemaining,
            period_end: entitlement.periodEnd,
            message: entitlement.message,
          }
        : null,
    };
  });