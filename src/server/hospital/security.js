import "server-only";
// Account security: the person's own factors, sessions and activity, and the
// administrator queue that recovers a lost second factor.
//
// These functions deliberately use loadActor rather than authorize: a person
// whose MFA enrolment is still outstanding is blocked from patient data, but
// must always be able to reach the page that fixes it.
import { defineAction, requireUser } from "@/server/action";
import { appUrl, sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";
import { resetUserMfa } from "@/server/auth/users";
import { revokeAuthSession } from "@/server/auth/session";
import { z } from "zod";
import {
  MFA_MANDATORY_ROLES,
  AccessError,
  asList,
  authorize,
  loadActor,
  mfaWithheld,
  writeAudit,
} from "@/server/hospital/access";
import { ROLE_MAP } from "@/lib/hospital/rbac";

const AUTH_ACTIONS = [
  "sign_in",
  "sign_in_failed",
  "sign_in_locked",
  "session_revoked",
  "unlock",
  "mfa_enroll",
  "mfa_reset_request",
  "mfa_reset_approve",
  "mfa_reset_complete",
];

const idInput = z.object({ id: z.string().min(1).max(60) });

// Roles live in assignments, not on the profile: a person can hold more than one
// in a facility. The highest-ranked active one is the one shown.
function primaryRole(assignments, staffId) {
  const mine = assignments.filter((a) => a.staff_id === staffId);
  if (!mine.length) return "";
  return mine.sort((a, b) => (ROLE_MAP[b.role_key]?.rank || 0) - (ROLE_MAP[a.role_key]?.rank || 0))[0]
    .role_key;
}

async function ownActor(db, user) {
  const actor = await loadActor(db, user);
  if (!actor) throw new AccessError("Your account is not attached to a facility.", "NO_STAFF");
  return actor;
}

// Revokes every open session for a person, except optionally the one calling.
async function revokeSessions(db, actor, { userId, keepSessionId, reason }) {
  const open = asList(
    await db.Session.filter(
      { user_id: userId, status: "active" },
      { sort: "-started_at", limit: 100 },
    ),
  );
  const targets = open.filter((s) => s.id !== keepSessionId);
  const now = new Date().toISOString();
  await Promise.all(
    targets.flatMap((s) => [
      db.Session.update(s.id, {
        status: "revoked",
        revoked_at: now,
        revoked_reason: reason,
      }),
      // The device's cookie stops working at once, not at its next heartbeat.
      revokeAuthSession(s.auth_session_id, reason),
    ]),
  );
  if (targets.length) {
    await writeAudit(db, actor, {
      action: "session_revoked",
      resourceType: "Session",
      resourceId: userId,
      detail: `${targets.length} session(s) revoked: ${reason}`,
    });
  }
  return targets.length;
}

export const getMySecurity = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await ownActor(db, context.user);
    const { staff, tenant } = actor;

    const [sessions, events, requests] = await Promise.all([
      db.Session.filter({ user_id: context.user.id }, { sort: "-started_at", limit: 20 }),
      db.AuditEvent.filter(
        { tenant_id: staff.tenant_id, actor_id: staff.user_id, action: { $in: AUTH_ACTIONS } },
        { sort: "-created_date", limit: 20 },
      ),
      db.RecoveryRequest.filter(
        { tenant_id: staff.tenant_id, staff_id: staff.id },
        { sort: "-created_date", limit: 5 },
      ),
    ]);

    const withheld = tenant ? mfaWithheld(tenant, actor, ["emr.view"]) : null;

    return {
      staff: { id: staff.id, full_name: staff.full_name, role_label: staff.role_label },
      policy: {
        require_mfa: !!tenant?.require_mfa,
        grace_days: Number(tenant?.mfa_grace_days ?? 7),
        mandatory_role: MFA_MANDATORY_ROLES.has(staff.staff_role),
        idle_timeout_minutes: Number(tenant?.idle_timeout_minutes) || 15,
        absolute_session_hours: Number(tenant?.absolute_session_hours) || 12,
      },
      mfa: {
        enrolled_at: staff.mfa_enrolled_at || "",
        withheld: !!withheld,
        message: withheld || "",
      },
      sessions: asList(sessions).map((s) => ({
        id: s.id,
        started_at: s.started_at || s.created_date,
        last_seen_at: s.last_seen_at || "",
        expires_at: s.expires_at || "",
        ip_address: s.ip_address || "",
        user_agent: s.user_agent || "",
        status: s.status,
      })),
      events: asList(events).map((e) => ({
        id: e.id,
        action: e.action,
        outcome: e.outcome,
        detail: e.detail || "",
        ip_address: e.ip_address || "",
        at: e.created_date,
      })),
      recovery: asList(requests).map((r) => ({
        id: r.id,
        status: r.status,
        reason: r.reason || "",
        requested_at: r.requested_at || r.created_date,
        identity_method: r.identity_method || "none",
        verified_by_name: r.verified_by_name || "",
        approver_name: r.approver_name || "",
        decline_reason: r.decline_reason || "",
      })),
    };
  });

export const revokeMySession = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await ownActor(db, context.user);
    const session = await db.Session.get(data.id).catch(() => null);
    if (!session || session.user_id !== context.user.id) {
      throw new AccessError("That session is not yours.", "NOT_FOUND", 404);
    }
    await db.Session.update(session.id, {
      status: "revoked",
      revoked_at: new Date().toISOString(),
      revoked_reason: "Signed out by the account holder",
    });
    await revokeAuthSession(session.auth_session_id, "Signed out by the account holder");
    await writeAudit(db, actor, {
      action: "session_revoked",
      resourceType: "Session",
      resourceId: session.id,
      detail: `Session from ${session.ip_address || "unknown address"} signed out`,
    });
    return { ok: true };
  });

export const revokeOtherSessions = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ keepSessionId: z.string().max(60).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await ownActor(db, context.user);
    const count = await revokeSessions(db, actor, {
      userId: context.user.id,
      keepSessionId: data.keepSessionId,
      reason: "Signed out from another device by the account holder",
    });
    return { revoked: count };
  });

export const requestRecovery = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      reason: z.string().min(5).max(400),
      contact_note: z.string().max(160).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await ownActor(db, context.user);
    const { staff, tenant } = actor;

    const open = asList(
      await db.RecoveryRequest.filter(
        {
          tenant_id: staff.tenant_id,
          staff_id: staff.id,
          status: { $in: ["awaiting_verification", "awaiting_approval"] },
        },
        { limit: 1 },
      ),
    );
    if (open.length) {
      throw new AccessError("You already have a recovery request open.", "ALREADY_OPEN", 409);
    }

    const created = await db.RecoveryRequest.create({
      tenant_id: staff.tenant_id,
      staff_id: staff.id,
      user_id: staff.user_id,
      staff_name: staff.full_name,
      staff_email: staff.user_email,
      staff_role: staff.staff_role,
      reason: data.reason,
      contact_note: data.contact_note || "",
      requested_at: new Date().toISOString(),
      status: "awaiting_verification",
      requires_second_approval: MFA_MANDATORY_ROLES.has(staff.staff_role),
    });

    await writeAudit(db, actor, {
      action: "mfa_reset_request",
      resourceType: "RecoveryRequest",
      resourceId: created.id,
      detail: `Recovery requested: ${data.reason}`,
    });

    return { ok: true, id: created.id };
  });

export const cancelRecovery = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const db = context.db;
    const actor = await ownActor(db, context.user);
    const request = await db.RecoveryRequest.get(data.id).catch(() => null);
    if (!request || request.user_id !== context.user.id) {
      throw new AccessError("Request not found.", "NOT_FOUND", 404);
    }
    if (!["awaiting_verification", "awaiting_approval"].includes(request.status)) {
      throw new AccessError("That request is already closed.", "CLOSED", 409);
    }
    await db.RecoveryRequest.update(request.id, { status: "cancelled" });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Administrator queue
// ---------------------------------------------------------------------------

export const getStaffSecurity = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.invite" });

    const [profiles, requests, assignments] = await Promise.all([
      db.StaffProfile.filter({ tenant_id: staff.tenant_id }, { sort: "full_name", limit: 200 }),
      db.RecoveryRequest.filter(
        { tenant_id: staff.tenant_id, status: { $in: ["awaiting_verification", "awaiting_approval"] } },
        { sort: "requested_at", limit: 50 },
      ),
      db.UserRoleAssignment.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { limit: 400 },
      ),
    ]);

    const roleRows = asList(assignments);
    const now = Date.now();
    return {
      staff: asList(profiles).map((p) => {
        const role = primaryRole(roleRows, p.id);
        return {
          id: p.id,
          full_name: p.full_name,
          user_email: p.user_email,
          staff_role: role,
          status: p.status,
          is_active: !!p.is_active,
          mfa_enrolled_at: p.mfa_enrolled_at || "",
          mfa_mandatory: MFA_MANDATORY_ROLES.has(role),
          last_sign_in_at: p.last_sign_in_at || "",
          locked_until:
            p.locked_until && new Date(p.locked_until).getTime() > now ? p.locked_until : "",
          failed_attempts: Number(p.failed_attempts) || 0,
        };
      }),
      requests: asList(requests).map((r) => ({
        id: r.id,
        staff_name: r.staff_name,
        staff_email: r.staff_email,
        staff_role: r.staff_role,
        status: r.status,
        reason: r.reason || "",
        contact_note: r.contact_note || "",
        requested_at: r.requested_at || r.created_date,
        identity_method: r.identity_method || "none",
        identity_note: r.identity_note || "",
        verified_by_name: r.verified_by_name || "",
        verified_at: r.verified_at || "",
        requires_second_approval: !!r.requires_second_approval,
      })),
    };
  });

export const unlockAccount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ staffId: z.string().min(1).max(60), note: z.string().max(200).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.invite" });
    const target = await db.StaffProfile.get(data.staffId).catch(() => null);
    if (!target || target.tenant_id !== staff.tenant_id) {
      throw new AccessError("Staff member not found.", "NOT_FOUND", 404);
    }
    await db.StaffProfile.update(target.id, {
      locked_until: "",
      failed_attempts: 0,
      failed_window_start: "",
      status: target.is_active ? "active" : target.status,
    });
    await writeAudit(db, staff, {
      action: "unlock",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `Account unlocked${data.note ? `: ${data.note}` : ""}`,
    });
    return { ok: true };
  });

export const verifyRecovery = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().min(1).max(60),
      method: z.enum(["in_person", "video_call", "phone_callback"]),
      note: z.string().min(3).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.invite" });
    const request = await db.RecoveryRequest.get(data.id).catch(() => null);
    if (!request || request.tenant_id !== staff.tenant_id) {
      throw new AccessError("Request not found.", "NOT_FOUND", 404);
    }
    if (request.status !== "awaiting_verification") {
      throw new AccessError("That request is not waiting for identity checks.", "WRONG_STATE", 409);
    }
    if (request.staff_id === staff.id) {
      throw new AccessError("You cannot verify your own recovery request.", "SELF_VERIFY");
    }
    await db.RecoveryRequest.update(request.id, {
      status: "awaiting_approval",
      identity_method: data.method,
      identity_note: data.note,
      verified_by_id: staff.user_id,
      verified_by_name: staff.full_name,
      verified_at: new Date().toISOString(),
    });
    await writeAudit(db, staff, {
      action: "mfa_reset_request",
      resourceType: "RecoveryRequest",
      resourceId: request.id,
      detail: `Identity verified (${data.method}) for ${request.staff_name}: ${data.note}`,
    });
    return { ok: true };
  });

export const declineRecovery = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1).max(60), reason: z.string().min(3).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "staff.invite" });
    const request = await db.RecoveryRequest.get(data.id).catch(() => null);
    if (!request || request.tenant_id !== staff.tenant_id) {
      throw new AccessError("Request not found.", "NOT_FOUND", 404);
    }
    if (!["awaiting_verification", "awaiting_approval"].includes(request.status)) {
      throw new AccessError("That request is already closed.", "WRONG_STATE", 409);
    }
    await db.RecoveryRequest.update(request.id, {
      status: "declined",
      decline_reason: data.reason,
      approver_id: staff.user_id,
      approver_name: staff.full_name,
      approved_at: new Date().toISOString(),
    });
    await writeAudit(db, staff, {
      action: "mfa_reset_approve",
      outcome: "denied",
      resourceType: "RecoveryRequest",
      resourceId: request.id,
      detail: `Recovery declined for ${request.staff_name}: ${data.reason}`,
    });
    return { ok: true };
  });

// The reset itself: attestation is cleared and every session ends, so the person
// must sign in again and enrol a new factor. No administrator ever sees or sets
// a password, a TOTP secret or a backup code.
export const approveRecovery = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1).max(60), note: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "staff.invite" });
    const request = await db.RecoveryRequest.get(data.id).catch(() => null);
    if (!request || request.tenant_id !== staff.tenant_id) {
      throw new AccessError("Request not found.", "NOT_FOUND", 404);
    }
    if (request.status !== "awaiting_approval") {
      throw new AccessError("That request has not passed the identity check yet.", "WRONG_STATE", 409);
    }
    if (request.staff_id === staff.id) {
      throw new AccessError("You cannot approve your own recovery request.", "SELF_APPROVE");
    }
    // Dual control: the person who verified identity cannot also approve, and an
    // administrator-role account always needs a second administrator.
    const verifierIsApprover = request.verified_by_id && request.verified_by_id === staff.user_id;
    if (request.requires_second_approval && verifierIsApprover) {
      throw new AccessError(
        "A second administrator must approve this reset. The person who verified identity cannot also approve it.",
        "SECOND_ADMIN_REQUIRED",
      );
    }

    const target = await db.StaffProfile.get(request.staff_id).catch(() => null);
    if (!target || target.tenant_id !== staff.tenant_id) {
      throw new AccessError("Staff member not found.", "NOT_FOUND", 404);
    }

    // The last administrator of a facility is never recovered in-app: there is
    // nobody left to hold the second key.
    const adminRoles = asList(
      await db.UserRoleAssignment.filter(
        { tenant_id: staff.tenant_id, role_key: "hospital_admin", is_active: true },
        { limit: 50 },
      ),
    );
    if (adminRoles.some((a) => a.staff_id === target.id)) {
      const others = adminRoles.map((a) => a.staff_id).filter((id) => id !== target.id);
      const live = others.length
        ? asList(
            await db.StaffProfile.filter(
              { id: { $in: others }, is_active: true },
              { limit: 20 },
            ),
          )
        : [];
      if (!live.length) {
        throw new AccessError(
          "This is the facility's only administrator. Recovery goes through platform support with the facility's authorised signatory.",
          "LAST_ADMIN",
        );
      }
    }

    const now = new Date().toISOString();
    const revoked = await revokeSessions(db, staff, {
      userId: request.user_id,
      reason: "MFA reset approved by an administrator",
    });

    // Remove the authenticator from the account itself and end every signed-in session.
    await resetUserMfa(request.user_id || target.user_id);

    await db.StaffProfile.update(target.id, {
      mfa_enrolled_at: "",
      sessions_revoked_at: now,
    });

    await db.RecoveryRequest.update(request.id, {
      status: "completed",
      approver_id: staff.user_id,
      approver_name: staff.full_name,
      approved_at: now,
      approval_note: data.note || "",
      completed_by_id: staff.user_id,
      completed_by_name: staff.full_name,
      completed_at: now,
      expires_at: new Date(Date.now() + 24 * 3_600_000).toISOString(),
    });

    await writeAudit(db, staff, {
      action: "mfa_reset_complete",
      resourceType: "StaffProfile",
      resourceId: target.id,
      detail: `MFA reset for ${target.full_name}; ${revoked} session(s) revoked`,
    });

    await sendEmail({
      to: target.user_email,
      subject: "Your HospitalOS two-factor authentication was reset",
      ...renderEmail({
        preheader: "An administrator reset your two-step verification. Sign in again to set it up.",
        heading: "Your two-step verification was reset",
        paragraphs: [
          `An administrator at ${tenant?.name || "your facility"} reset the two-step verification on your account, and every session has been signed out.`,
          "Sign in again and set up a new method: an authenticator app, email codes or text messages.",
        ],
        button: { label: "Sign in", url: appUrl("/login") },
        note: "Didn't ask for this? Contact your facility administrator immediately.",
      }),
    }).catch(() => {});

    return { ok: true, revoked };
  });