import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getDb } from "@/server/db/store";
import { appUrl } from "@/server/mail";
import { AuthError, findUserByEmail, normalizeEmail } from "@/server/auth/users";

// "Continue with Google": OAuth 2.0 authorization code flow with PKCE and an OpenID Connect ID token.
// Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (a "Web application" OAuth client in Google
// Cloud Console) with the authorised redirect URI  <APP_URL>/api/auth/google/callback.
// Optional GOOGLE_ALLOWED_DOMAINS (comma-separated) limits sign-in to Google Workspace domains.

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const googleRedirectUri = () => appUrl("/api/auth/google/callback");

const b64url = (buf) => buf.toString("base64url");

// What the start step remembers (in a short-lived signed cookie) for the callback to check.
export function newAuthRequest() {
  const verifier = b64url(randomBytes(32));
  return {
    state: b64url(randomBytes(24)),
    nonce: b64url(randomBytes(24)),
    verifier,
    challenge: b64url(createHash("sha256").update(verifier).digest()),
  };
}

export function authorizationUrl({ state, nonce, challenge }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

// Exchanges the code and returns the verified ID-token claims.
export async function exchangeCode({ code, verifier, nonce }) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  const tokens = await res.json().catch(() => ({}));
  if (!res.ok || !tokens.id_token) throw new AuthError("Google sign-in did not complete. Try again.", 400, "google_exchange");
  const { payload } = await jwtVerify(tokens.id_token, jwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  if (payload.nonce !== nonce) throw new AuthError("Google sign-in did not complete. Try again.", 400, "google_nonce");
  return payload;
}

// Finds or creates the account for a verified Google identity.
export async function userFromGoogle(claims) {
  const email = normalizeEmail(claims.email);
  if (!email || claims.email_verified !== true) {
    throw new AuthError("Your Google account's email address is not verified.", 403, "google_unverified");
  }
  const allowed = String(process.env.GOOGLE_ALLOWED_DOMAINS || "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(String(claims.hd || email.split("@")[1]).toLowerCase())) {
    throw new AuthError("Sign in with your organisation's Google account.", 403, "google_domain");
  }

  const db = getDb();
  const [linked] = await db.User.filter({ google_sub: claims.sub }, { limit: 1 });
  if (linked) return linked;

  const existing = await findUserByEmail(email);
  if (existing) {
    if (existing.google_sub && existing.google_sub !== claims.sub) {
      throw new AuthError("This email is linked to a different Google account.", 409, "google_conflict");
    }
    const patch = { google_sub: claims.sub };
    if (!existing.email_verified) {
      // An unconfirmed sign-up may have been started by someone else: Google proves the address,
      // so the password nobody confirmed is discarded.
      Object.assign(patch, { email_verified: true, email_verified_at: new Date().toISOString(), password_hash: "" });
    }
    if (!existing.full_name && claims.name) patch.full_name = String(claims.name).slice(0, 120);
    return db.User.update(existing.id, patch);
  }

  return db.User.create({
    email,
    full_name: String(claims.name || "").slice(0, 120),
    google_sub: claims.sub,
    email_verified: true,
    email_verified_at: new Date().toISOString(),
    password_hash: "",
    session_version: 1,
    mfa_enabled: false,
  });
}
