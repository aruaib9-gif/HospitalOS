import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { appUrl, sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";
import { getSessionClaims } from "@/server/auth/session";
import { z } from "zod";
import {
  LOCK_ATTEMPTS,
  LOCK_MINUTES,
  LOCK_WINDOW_MINUTES,
  asList,
  loadActor,
  requestMeta,
  writeAudit,
} from "@/server/hospital/access";


// Called by the client right after the platform sign-in succeeds.
export const startSession = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const actor = await loadActor(db, context.user);
    if (!actor) return { ok: false };
    const { staff, tenant } = actor;
    if (!staff.is_active || staff.status === "deactivated") return { ok: false, reason: "deactivated" };

    // A lock must survive a successful platform sign-in: the platform does not
    // know about this facility's lockout, so the app enforces it here.
    const locked = await db.StaffProfile.get(staff.id).catch(() => null);
    if (locked?.locked_until && new Date(locked.locked_until).getTime() > Date.now()) {
      return { ok: false, reason: "locked" };
    }

    const meta = requestMeta();
    const now = new Date().toISOString();
    // One shift. The absolute limit is fixed when the session opens, so a later
    // policy change never silently extends a session already in use.
    const absoluteHours = Number(tenant?.absolute_session_hours) || 12;

    const claims = await getSessionClaims();
    const session = await db.Session.create({
      // The sign-in this workspace session rides on: revoking the row revokes the cookie too.
      auth_session_id: claims?.sid || "",
      tenant_id: staff.tenant_id,
      user_id: context.user.id,
      staff_id: staff.id,
      staff_name: staff.full_name,
      started_at: now,
      last_seen_at: now,
      expires_at: new Date(Date.now() + absoluteHours * 3_600_000).toISOString(),
      ip_address: meta.ip,
      user_agent: meta.agent,
      status: "active",
    });

    await db.StaffProfile.update(staff.id, {
      failed_attempts: 0,
      failed_window_start: "",
      locked_until: "",
      last_sign_in_at: now,
      status: "active",
    });

    await writeAudit(db, actor, {
      action: "sign_in",
      resourceType: "Session",
      resourceId: session.id,
      detail: `Signed in from ${meta.ip}`,
    });

    return { ok: true, sessionId: session.id };
  });

// Every 30 seconds from the client: proves the account is still active and the
// session has not been revoked, so a deactivation lands within a minute.
export const heartbeat = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sessionId: z.string().max(60).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    // The heartbeat runs every few seconds per open tab, so it reads the one
    // thing it needs (is this person still active?) instead of resolving the
    // whole actor, roles, tenant and entitlement. That fan-out, multiplied by
    // every tab, was exhausting the app's shared request budget.
    const profiles = asList(
      await db.StaffProfile.filter({ user_id: context.user.id }, { limit: 20 }),
    );
    // No staff profile is a provisioning problem, not a revocation: the app
    // shows the "not attached" screen rather than signing the person out.
    if (!profiles.length) return { active: true, reason: "no_staff" };

    const live = profiles.filter((p) => p.is_active && p.status !== "deactivated");
    if (!live.length) return { active: false, reason: "deactivated" };

    if (data?.sessionId) {
      const session = await db.Session.get(data.sessionId).catch(() => null);
      if (session && session.user_id === context.user.id) {
        if (session.status === "revoked") return { active: false, reason: "revoked" };
        // One shift is the most a session may last; past that the person signs
        // in again, with MFA. Enforced here, so it lands inside a minute even if
        // the tab was closed and reopened.
        if (session.expires_at && new Date(session.expires_at).getTime() <= Date.now()) {
          await db.Session.update(session.id, {
            status: "ended",
            ended_at: new Date().toISOString(),
            revoked_reason: "Absolute session limit reached",
          });
          return { active: false, reason: "expired" };
        }
        // Touch the row at most once every five minutes, not on every beat.
        const seen = session.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
        if (Date.now() - seen > 5 * 60_000) {
          await db.Session.update(session.id, { last_seen_at: new Date().toISOString() });
        }
      }
    }

    return { active: true };
  });

export const endSession = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sessionId: z.string().max(60).optional() }))
  .handler(async ({ data, context }) => {
    if (!data?.sessionId) return { ok: true };
    const db = context.db;
    const session = await db.Session.get(data.sessionId).catch(() => null);
    if (session && session.user_id === context.user.id) {
      await db.Session.update(session.id, {
        status: "ended",
        ended_at: new Date().toISOString(),
      });
    }
    return { ok: true };
  });

// Called by the sign-in endpoint (src/app/api/auth/[action]/route.js) after a wrong
// password, so only a real failed attempt counts towards a lock.
export async function recordSignInFailureFor(db, rawEmail) {
  const email = String(rawEmail || "").trim().toLowerCase();
  const profiles = asList(
    await db.StaffProfile.filter({ user_email: email }, { limit: 10 }),
  );
  if (!profiles.length) return { locked: false };

  // The thresholds belong to the facility, so a hospital that wants a shorter
  // leash than the default gets one.
  const tenantIds = [...new Set(profiles.map((p) => p.tenant_id).filter(Boolean))];
  const tenants = tenantIds.length
    ? asList(await db.Tenant.filter({ id: { $in: tenantIds } }, { limit: 10 }))
    : [];
  const limitsFor = (tenantId) => {
    const tenant = tenants.find((t) => t.id === tenantId);
    return {
      attempts: Number(tenant?.lockout_attempts) || LOCK_ATTEMPTS,
      minutes: Number(tenant?.lockout_minutes) || LOCK_MINUTES,
    };
  };

  const now = Date.now();
  let locked = false;

  for (const profile of profiles) {
    const limits = limitsFor(profile.tenant_id);
    const windowStart = profile.failed_window_start
      ? new Date(profile.failed_window_start).getTime()
      : 0;
    const fresh = !windowStart || now - windowStart > LOCK_WINDOW_MINUTES * 60_000;
    const attempts = (fresh ? 0 : profile.failed_attempts || 0) + 1;

    const patch = {
      failed_attempts: attempts,
      failed_window_start: new Date(fresh ? now : windowStart).toISOString(),
    };
    if (attempts >= limits.attempts) {
      patch.locked_until = new Date(now + limits.minutes * 60_000).toISOString();
      if (profile.is_active) patch.status = "locked";
      locked = true;
      // Tell the person, so a real owner notices an attack on their account.
      await sendEmail({
        to: profile.user_email,
        subject: "Your HospitalOS account was locked",
        ...renderEmail({
          preheader: `${attempts} failed sign-in attempts. Locked for ${limits.minutes} minutes.`,
          heading: "Your account was locked",
          paragraphs: [
            `There were ${attempts} failed sign-in attempts on your account, so it is locked for ${limits.minutes} minutes to keep patient records safe.`,
            "After that you can sign in again. Forgot your password? Reset it from the sign-in page.",
          ],
          details: [["Locked until", new Date(now + limits.minutes * 60_000).toUTCString().replace(" GMT", " UTC")]],
          button: { label: "Reset my password", url: appUrl("/forgot-password") },
          note: "Wasn't you? Someone may be trying to get into your account. Tell your facility administrator.",
        }),
      }).catch(() => {});
    }
    await db.StaffProfile.update(profile.id, patch);
    await writeAudit(db, profile, {
      action: locked ? "sign_in_locked" : "sign_in_failed",
      outcome: "denied",
      resourceType: "StaffProfile",
      resourceId: profile.id,
      detail: `Failed sign-in, attempt ${attempts} of ${limits.attempts} in ${LOCK_WINDOW_MINUTES} minutes`,
    });
  }

  return { locked };
}

// Whether any staff profile for this email is inside a lockout window.
export async function signInLockFor(db, rawEmail) {
  const email = String(rawEmail || "").trim().toLowerCase();
  const profiles = asList(
    await db.StaffProfile.filter({ user_email: email }, { limit: 10 }),
  );
  const locked = profiles.find(
    (p) => p.locked_until && new Date(p.locked_until).getTime() > Date.now(),
  );
  return locked ? { locked: true, unlockAt: locked.locked_until } : { locked: false };
}