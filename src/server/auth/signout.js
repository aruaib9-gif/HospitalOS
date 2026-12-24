import "server-only";
import { getDb } from "@/server/db/store";
import { asList, writeAudit } from "@/server/hospital/access";
import { requestOrigin, revokeAllAuthSessions, revokeAuthSession } from "@/server/auth/session";

// The server half of signing out, for claims read from a (possibly already revoked) cookie.
//  - this sign-in's AuthSession is revoked, so the token is dead even if a copy survives;
//  - `everywhere` revokes every sign-in of the account (session_version bump);
//  - the workspace Session rows behind it are closed, so the Security page shows them ended;
//  - the sign-out is written to each facility's audit trail.
export async function signOut(claims, { everywhere = false, sessionId } = {}) {
  const db = getDb();
  const userId = claims.sub;
  const user = await db.User.get(userId).catch(() => null);
  // A token from before a password reset or an earlier "everywhere" is already dead: clear the
  // cookie, but don't let it end anything newer.
  if (!user || (user.session_version || 1) !== claims.sv) return;

  if (everywhere) await revokeAllAuthSessions(userId, "Signed out of all devices");
  else await revokeAuthSession(claims.sid, "Signed out");

  const now = new Date().toISOString();
  const open = asList(await db.Session.filter({ user_id: userId, status: "active" }, { limit: 200 }));
  const mine = open.filter(
    (s) => everywhere || (claims.sid && s.auth_session_id === claims.sid) || (sessionId && s.id === sessionId),
  );
  await Promise.all(
    mine.map((s) =>
      db.Session.update(s.id, {
        status: everywhere && s.id !== sessionId ? "revoked" : "ended",
        ended_at: now,
        ...(everywhere ? { revoked_at: now, revoked_reason: "Signed out of all devices" } : {}),
      }),
    ),
  );

  const { ip } = await requestOrigin();
  const profiles = asList(await db.StaffProfile.filter({ user_id: userId }, { limit: 20 }));
  await Promise.all(
    profiles.map((staff) =>
      writeAudit(db, staff, {
        action: "sign_out",
        resourceType: "Session",
        resourceId: mine.find((s) => s.tenant_id === staff.tenant_id)?.id || userId,
        detail: everywhere ? `Signed out of all devices from ${ip}` : `Signed out from ${ip}`,
      }).catch(() => {}),
    ),
  );
}
