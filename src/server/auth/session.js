import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { getDb } from "@/server/db/store";

// Signed-in state is a JWT in an httpOnly cookie. The token carries the user id, the user's
// `session_version` and `sid`, the id of an AuthSession record made at sign-in.
//  - Signing out revokes that AuthSession, so the token stops working on the server at once,
//    even if a copy of the cookie survives somewhere.
//  - Bumping `session_version` (password reset, MFA reset, "sign out everywhere") invalidates
//    every token issued before it.
// AuthSession records carry a TTL index on `expire_at`, so MongoDB clears them after expiry.

export const SESSION_COOKIE = "hos_session";
const SESSION_HOURS = Number(process.env.SESSION_HOURS) || 12;
const DEV_SECRET = "hospitalos-development-secret-change-me-0123456789";

let warned = false;
function secretKey() {
  let secret = process.env.AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET is not set. Generate one with `openssl rand -base64 48`.");
    }
    if (!warned) {
      console.warn("[auth] AUTH_SECRET is not set; using an insecure development secret.");
      warned = true;
    }
    secret = DEV_SECRET;
  }
  return new TextEncoder().encode(secret);
}

export async function signToken(payload, expiresIn) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey());
}

export async function verifyToken(token, purpose) {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if ((payload.purpose || "session") !== purpose) return null;
    return payload;
  } catch {
    return null;
  }
}

// Where a request comes from, for the session list and audit trail.
export async function requestOrigin() {
  try {
    const h = await headers();
    return {
      ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "unknown",
      agent: h.get("user-agent") || "unknown",
    };
  } catch {
    return { ip: "unknown", agent: "unknown" };
  }
}

export async function createSession(user) {
  const meta = await requestOrigin();
  const record = await getDb().AuthSession.create({
    user_id: user.id,
    ip_address: meta.ip || "",
    user_agent: String(meta.agent || "").slice(0, 300),
    expire_at: new Date(Date.now() + SESSION_HOURS * 3_600_000),
    revoked_at: "",
  });
  const token = await signToken(
    { sub: user.id, sv: user.session_version || 1, sid: record.id, purpose: "session" },
    `${SESSION_HOURS}h`,
  );
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
}

// The first factor passed but a second one is due: a 10-minute token naming the user. Password
// sign-in hands it back in the response; Google sign-in (a redirect) parks it in a cookie.
export const MFA_COOKIE = "hos_mfa";

export async function issueMfaToken(user) {
  return signToken({ sub: user.id, sv: user.session_version || 1, purpose: "mfa" }, "10m");
}

export async function setPendingMfaCookie(token) {
  const jar = await cookies();
  jar.set(MFA_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    maxAge: 600,
  });
}

export async function readPendingMfaToken() {
  const jar = await cookies();
  return jar.get(MFA_COOKIE)?.value || "";
}

export async function clearPendingMfaCookie() {
  const jar = await cookies();
  jar.delete({ name: MFA_COOKIE, path: "/api/auth" });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete({ name: SESSION_COOKIE, path: "/" });
}

// The verified claims of this request's session cookie ({ sub, sv, sid }), or null. Says nothing
// about revocation: use getSessionUser() to decide whether someone is signed in.
export async function getSessionClaims() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token, "session");
  return payload?.sub ? payload : null;
}

// Ends one sign-in on the server. Safe to call more than once.
export async function revokeAuthSession(sid, reason = "Signed out") {
  if (!sid) return;
  const db = getDb();
  const record = await db.AuthSession.get(sid).catch(() => null);
  if (record && !record.revoked_at) {
    await db.AuthSession.update(sid, { revoked_at: new Date().toISOString(), revoked_reason: reason });
  }
}

// Ends every sign-in of one user: bumps session_version (which also kills tokens that predate
// AuthSession records) and marks the open AuthSessions revoked.
export async function revokeAllAuthSessions(userId, reason = "Signed out everywhere") {
  const db = getDb();
  const user = await db.User.get(userId).catch(() => null);
  if (!user) return;
  await db.User.update(userId, { session_version: (user.session_version || 1) + 1 });
  const open = await db.AuthSession.filter({ user_id: userId, revoked_at: "" }, { limit: 500 });
  const now = new Date().toISOString();
  await Promise.all(
    (Array.isArray(open) ? open : []).map((r) => db.AuthSession.update(r.id, { revoked_at: now, revoked_reason: reason })),
  );
}

const LEGACY = Symbol("legacy-token");

// The signed-in user record (with secrets), or null.
export async function getSessionUser() {
  const payload = await getSessionClaims();
  if (!payload) return null;
  const db = getDb();
  const [user, record] = await Promise.all([
    db.User.get(payload.sub).catch(() => null),
    // Tokens issued before sign-ins were recorded carry no sid; they lapse within SESSION_HOURS.
    payload.sid ? db.AuthSession.get(payload.sid).catch(() => null) : Promise.resolve(LEGACY),
  ]);
  if (!user || user.disabled) return null;
  if ((user.session_version || 1) !== payload.sv) return null;
  if (record !== LEGACY && (!record || record.revoked_at || record.user_id !== user.id)) return null;
  return user;
}

// What the browser and server code see of a user: never the password hash or MFA secret.
export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name || "",
    email_verified: !!user.email_verified,
    mfa_enabled: !!user.mfa_enabled,
    mfa_methods: [user.mfa_secret ? "totp" : null, user.mfa_email ? "email" : null, user.mfa_phone ? "sms" : null].filter(Boolean),
    has_password: !!user.password_hash,
    google_linked: !!user.google_sub,
    created_date: user.created_date,
  };
}
