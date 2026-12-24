import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb } from "@/server/db/store";

// Signed-in state is a JWT in an httpOnly cookie. The token carries the user id and the user's
// `session_version`; bumping that version (password reset, MFA reset, "sign out everywhere")
// invalidates every token issued before it.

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

export async function createSession(user) {
  const token = await signToken(
    { sub: user.id, sv: user.session_version || 1, purpose: "session" },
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
  jar.delete(SESSION_COOKIE);
}

// The signed-in user record (with secrets), or null.
export async function getSessionUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token, "session");
  if (!payload?.sub) return null;
  const user = await getDb().User.get(payload.sub).catch(() => null);
  if (!user || user.disabled) return null;
  if ((user.session_version || 1) !== payload.sv) return null;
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
    mfa_methods: [user.mfa_secret ? "totp" : null, user.mfa_phone ? "sms" : null].filter(Boolean),
    has_password: !!user.password_hash,
    google_linked: !!user.google_sub,
    created_date: user.created_date,
  };
}
