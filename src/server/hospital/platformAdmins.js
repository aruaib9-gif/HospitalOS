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

// Onboarding authority (tenant.create) is the platform scope: a facility admin
// holds no tenant.* permission, so this can never be reached from a facility.
const PLATFORM_ROLE = "platform_super_admin";
const GATE = { action: "tenant.create", tenantId: PLATFORM_TENANT };

export const listPlatformAdmins = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await authorize(db, context.user, GATE);

    const [profiles, assignments] = await Promise.all([
      db.StaffProfile.filter({ tenant_id: PLATFORM_TENANT }, { sort: "full_name", limit: 50 }),
      db.UserRoleAssignment.filter(
        { tenant_id: PLATFORM_TENANT, role_key: PLATFORM_ROLE, is_active: true },
        { limit: 50 },
      ),
    ]);

    const adminIds = new Set(asList(assignments).map((a) => a.staff_id));

    return asList(profiles)
      .filter((p) => adminIds.has(p.id))
      .map((p) => ({
        id: p.id,
        full_name: p.full_name,
        user_email: p.user_email,
        status: p.status,
        claimed: !!p.user_id,
        last_sign_in_at: p.last_sign_in_at || "",
      }));
  });

// The platform role is never assignable from the facility team screen, and it is
// granted only to the first sign-in of an empty install. Without this, losing that
// one account leaves the install with no way to onboard or recover anything.
export const invitePlatformAdmin = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      email: z
        .string()
        .min(5)
        .max(160)
        .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address"),
      full_name: z.string().min(2).max(80),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, GATE);
    await ensureRbacSeed(db);

    const email = data.email.trim().toLowerCase();
    const existing = asList(
      await db.StaffProfile.filter(
        { tenant_id: PLATFORM_TENANT, user_email: email },
        { limit: 1 },
      ),
    );
    if (existing.length) {
      throw Object.assign(new Error("That person already holds a platform account."), {
        status: 400,
      });
    }

    const profile = await db.StaffProfile.create({
      tenant_id: PLATFORM_TENANT,
      user_email: email,
      full_name: data.full_name.trim(),
      status: "invited",
      is_active: true,
    });

    await db.UserRoleAssignment.create({
      tenant_id: PLATFORM_TENANT,
      staff_id: profile.id,
      role_key: PLATFORM_ROLE,
      branch_id: "",
      is_active: true,
      assigned_by_id: context.user.id,
      assigned_by_name: staff.full_name,
      assigned_at: new Date().toISOString(),
    });

    try {
      await inviteUser(email);
    } catch {
      // Mail failure: the invite record still claims on next sign-in.
    }

    await writeAudit(db, staff, {
      action: "invite",
      resourceType: "StaffProfile",
      resourceId: profile.id,
      detail: `Platform admin invited: ${email}`,
    });

    return { id: profile.id, full_name: profile.full_name, user_email: email };
  });