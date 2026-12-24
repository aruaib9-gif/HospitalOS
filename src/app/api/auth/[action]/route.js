import { z } from "zod";
import { errorResponse, ValidationError } from "@/server/action";
import { getDb } from "@/server/db/store";
import { recordSignInFailureFor, signInLockFor } from "@/server/hospital/session";
import {
  clearPendingMfaCookie,
  clearSession,
  createSession,
  getSessionClaims,
  getSessionUser,
  issueMfaToken,
  publicUser,
  readPendingMfaToken,
  verifyToken,
} from "@/server/auth/session";
import { signOut } from "@/server/auth/signout";
import { generateSecret, otpauthUrl, verifyTotp } from "@/server/auth/totp";
import {
  consumeCode,
  consumeSmsCode,
  maskEmail,
  mfaMethods,
  mfaSummary,
  refreshMfaState,
  sendEmailCode,
  sendSmsCode,
  signInMethods,
  verifyMfaCode,
} from "@/server/auth/mfa";
import { googleConfigured } from "@/server/auth/google";
import { maskPhone, normalizePhone, smsAvailable } from "@/server/sms";
import { assertSameOrigin, clientIp, rateLimit } from "@/server/security";
import {
  AuthError,
  PASSWORD_POLICY,
  findUserByEmail,
  registerUser,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  verifyEmail,
  verifyPassword,
} from "@/server/auth/users";

// /api/auth/<action>: sign-up, sign-in with an optional second step (authenticator app or text
// message), sign-out, password reset and MFA management. The session is an httpOnly cookie.
// Google sign-in lives in ../google/[step]/route.js.

export const dynamic = "force-dynamic";

const email = z.string().trim().min(3).max(254);
const password = z.string().min(1).max(200);
const code = z.string().trim().min(6).max(10);
const method = z.enum(["totp", "sms", "email"]);
const mfaToken = z.string().max(2000).optional();

const parse = (schema, body) => {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw new ValidationError(result.error.issues);
  return result.data;
};

async function signedInUser() {
  const user = await getSessionUser();
  if (!user) throw new AuthError("Sign in to continue.", 401, "UNAUTHORIZED");
  return user;
}

// The user waiting on a second factor: from the token in the body (password sign-in) or the
// pending-MFA cookie (Google sign-in).
async function pendingMfaUser(token) {
  const payload = await verifyToken(token || (await readPendingMfaToken()), "mfa");
  const expired = () => new AuthError("This sign-in has expired. Sign in again.", 401, "mfa_expired");
  if (!payload?.sub) throw expired();
  const user = await getDb().User.get(payload.sub).catch(() => null);
  if (!user || user.disabled || (user.session_version || 1) !== payload.sv) throw expired();
  return user;
}

// What a pending second step may offer.
const challengeDetails = (user) => ({
  methods: signInMethods(user),
  phone_hint: maskPhone(user.mfa_phone),
  email_hint: maskEmail(user.email),
});

const challengeFor = async (user) => ({
  mfa_required: true,
  mfa_token: await issueMfaToken(user),
  ...challengeDetails(user),
});

const handlers = {
  async me() {
    const user = await getSessionUser();
    return { user: publicUser(user) };
  },

  // What the sign-in pages may offer.
  async config() {
    return { password_policy: PASSWORD_POLICY, google: googleConfigured(), sms: smsAvailable() };
  },

  async register(body) {
    const data = parse(z.object({ email, password, full_name: z.string().max(120).optional() }), body);
    const user = await registerUser(data);
    return { ok: true, email: user.email, verification_required: true };
  },

  async "verify-email"(body) {
    const data = parse(z.object({ email, code }), body);
    const user = await verifyEmail(data);
    await createSession(user);
    return { user: publicUser(user) };
  },

  async "resend-code"(body) {
    const data = parse(z.object({ email }), body);
    await resendVerification(data);
    return { ok: true };
  },

  async login(body) {
    const data = parse(z.object({ email, password }), body);
    // Facility lockout policy: repeated failures lock the staff account for a while.
    const lock = await signInLockFor(getDb(), data.email);
    if (lock.locked) {
      throw new AuthError("Too many failed attempts. This account is locked for a few minutes.", 423, "ACCOUNT_LOCKED");
    }
    const user = await findUserByEmail(data.email);
    const valid = await verifyPassword(user, data.password);
    if (!user || !valid || user.disabled) {
      const { locked } = await recordSignInFailureFor(getDb(), data.email).catch(() => ({ locked: false }));
      if (locked) throw new AuthError("Too many failed attempts. This account is now locked for a few minutes.", 423, "ACCOUNT_LOCKED");
      throw new AuthError(
        user && !user.password_hash && user.google_sub
          ? "This account signs in with Google. Use Continue with Google, or set a password with Forgot password."
          : "Invalid email or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }
    if (!user.email_verified) {
      await resendVerification({ email: user.email });
      throw new AuthError("Confirm your email first: we sent you a new code.", 403, "email_unverified");
    }
    if (mfaMethods(user).length) return challengeFor(user);
    await createSession(user);
    return { user: publicUser(user) };
  },

  // Describes a pending second step (used after Google sign-in, where the token is in a cookie).
  async "mfa-challenge"(body) {
    const data = parse(z.object({ mfa_token: mfaToken }), body);
    const user = await pendingMfaUser(data.mfa_token);
    return challengeDetails(user);
  },

  async "mfa-send-email"(body) {
    const data = parse(z.object({ mfa_token: mfaToken }), body);
    const user = await pendingMfaUser(data.mfa_token);
    if (!signInMethods(user).includes("email")) throw new AuthError("Email codes aren't set up for this account.", 400, "no_email");
    await rateLimit(`email:login:${user.id}`, { limit: 5, windowSeconds: 900 });
    await sendEmailCode(user, "email_login");
    return { ok: true, email_hint: maskEmail(user.email) };
  },

  async "mfa-send-sms"(body) {
    const data = parse(z.object({ mfa_token: mfaToken }), body);
    const user = await pendingMfaUser(data.mfa_token);
    if (!user.mfa_phone) throw new AuthError("No phone is set up for this account.", 400, "no_sms");
    await rateLimit(`sms:login:${user.id}`, { limit: 5, windowSeconds: 900 });
    await sendSmsCode(user, user.mfa_phone, "sms_login");
    return { ok: true, phone_hint: maskPhone(user.mfa_phone) };
  },

  async "mfa-verify"(body) {
    const data = parse(z.object({ mfa_token: mfaToken, code, method: method.optional() }), body);
    const user = await pendingMfaUser(data.mfa_token);
    await rateLimit(`mfa:verify:${user.id}`, { limit: 10, windowSeconds: 600 });
    const allowed = signInMethods(user);
    const use = data.method || allowed[0];
    if (!allowed.includes(use)) throw new AuthError("Choose another way to verify.", 400, "method_unavailable");
    await verifyMfaCode(user, use, data.code, "sms_login");
    await clearPendingMfaCookie();
    await createSession(user);
    return { user: publicUser(user) };
  },

  // Ends this sign-in on the server (or, with `everywhere`, every sign-in of this account),
  // closes the matching workspace sessions, records it in the audit trail and drops the cookies.
  // Works without a valid session too, so a half-signed-out browser can always finish.
  async logout(body) {
    const data = parse(
      z.object({ everywhere: z.boolean().optional(), sessionId: z.string().max(60).optional() }),
      body,
    );
    const claims = await getSessionClaims();
    if (claims) await signOut(claims, data);
    await clearSession();
    await clearPendingMfaCookie();
    return { ok: true };
  },

  async "forgot-password"(body) {
    const data = parse(z.object({ email }), body);
    await requestPasswordReset(data);
    // The same answer whether or not the address has an account.
    return { ok: true };
  },

  async "reset-password"(body) {
    const data = parse(z.object({ token: z.string().min(10).max(200), password }), body);
    await resetPassword(data);
    await clearSession();
    return { ok: true };
  },

  async "mfa-status"() {
    const user = await signedInUser();
    return { ...mfaSummary(user), sms_available: smsAvailable(), proof_methods: signInMethods(user) };
  },

  // --- Authenticator app ---------------------------------------------------

  // Starts enrolment: a fresh secret, confirmed by mfa-enable with a code from the app.
  async "mfa-setup"() {
    const user = await signedInUser();
    const secret = generateSecret();
    await getDb().User.update(user.id, { mfa_pending_secret: secret });
    return { secret, otpauth_url: otpauthUrl({ secret, account: user.email }) };
  },

  async "mfa-enable"(body) {
    const data = parse(z.object({ code }), body);
    const user = await signedInUser();
    if (!user.mfa_pending_secret) throw new AuthError("Start the setup again.", 409, "no_pending_setup");
    if (!verifyTotp(user.mfa_pending_secret, data.code)) {
      throw new AuthError("That code didn't work. Check the time on your phone and try the current code.", 400, "invalid_code");
    }
    const updated = await refreshMfaState(user.id, { mfa_secret: user.mfa_pending_secret, mfa_pending_secret: "" });
    return { user: publicUser(updated) };
  },

  // --- Text message ----------------------------------------------------------

  async "mfa-sms-setup"(body) {
    const data = parse(z.object({ phone: z.string().min(6).max(24) }), body);
    const user = await signedInUser();
    if (!smsAvailable()) throw new AuthError("Text messages are not available.", 409, "sms_unavailable");
    const phone = normalizePhone(data.phone);
    if (!phone) throw new AuthError("Enter a valid mobile number, e.g. 0803 123 4567 or +2348031234567.", 400, "invalid_phone");
    await rateLimit(`sms:setup:${user.id}`, { limit: 5, windowSeconds: 3600 });
    await sendSmsCode(user, phone, "sms_setup");
    return { ok: true, phone_hint: maskPhone(phone) };
  },

  async "mfa-sms-enable"(body) {
    const data = parse(z.object({ code }), body);
    const user = await signedInUser();
    const phone = await consumeSmsCode(user, "sms_setup", data.code);
    const updated = await refreshMfaState(user.id, { mfa_phone: phone });
    return { user: publicUser(updated) };
  },

  // A code to prove it is you before removing the phone method.
  async "mfa-sms-proof"() {
    const user = await signedInUser();
    if (!user.mfa_phone) throw new AuthError("No phone is set up for this account.", 400, "no_sms");
    await rateLimit(`sms:proof:${user.id}`, { limit: 5, windowSeconds: 900 });
    await sendSmsCode(user, user.mfa_phone, "sms_proof");
    return { ok: true, phone_hint: maskPhone(user.mfa_phone) };
  },

  // --- Email codes -----------------------------------------------------------

  // Sends a code to the account's own address; mfa-email-enable confirms it.
  async "mfa-email-setup"() {
    const user = await signedInUser();
    if (!user.email_verified) throw new AuthError("Confirm your email address first.", 409, "email_unverified");
    await rateLimit(`email:setup:${user.id}`, { limit: 5, windowSeconds: 3600 });
    await sendEmailCode(user, "email_setup");
    return { ok: true, email_hint: maskEmail(user.email) };
  },

  async "mfa-email-enable"(body) {
    const data = parse(z.object({ code }), body);
    const user = await signedInUser();
    await consumeCode(user, "email_setup", data.code);
    const updated = await refreshMfaState(user.id, { mfa_email: true });
    return { user: publicUser(updated) };
  },

  // A code to prove it is you before a change, by email.
  async "mfa-email-proof"() {
    const user = await signedInUser();
    if (!signInMethods(user).includes("email")) throw new AuthError("Email codes aren't set up for this account.", 400, "no_email");
    await rateLimit(`email:proof:${user.id}`, { limit: 5, windowSeconds: 900 });
    await sendEmailCode(user, "email_proof");
    return { ok: true, email_hint: maskEmail(user.email) };
  },

  // --- Removing a method -----------------------------------------------------

  // Removes one method, proven with a current code from that same method.
  async "mfa-disable"(body) {
    // `proof` is the method the code came from; by default the one being removed.
    const data = parse(z.object({ code, method: method.optional(), proof: method.optional() }), body);
    const user = await signedInUser();
    const target = data.method || "totp";
    const proof = data.proof || target;
    if (!signInMethods(user).includes(proof)) throw new AuthError("Choose another way to confirm it's you.", 400, "method_unavailable");
    await rateLimit(`mfa:disable:${user.id}`, { limit: 10, windowSeconds: 900 });
    await verifyMfaCode(user, proof, data.code, "sms_proof");
    const patch =
      target === "sms" ? { mfa_phone: "" } : target === "email" ? { mfa_email: false } : { mfa_secret: "", mfa_pending_secret: "" };
    const updated = await refreshMfaState(user.id, patch);
    return { user: publicUser(updated) };
  },
};

const GET_ACTIONS = new Set(["me", "config", "mfa-status"]);

// Per-action limits, counted per client IP and, where the body names an account, per email too.
// [limit, windowSeconds]
const LIMITS = {
  login: { ip: [30, 300], email: [15, 900] },
  "mfa-verify": { ip: [30, 300] },
  "mfa-send-sms": { ip: [10, 900] },
  "mfa-send-email": { ip: [10, 900] },
  "mfa-email-setup": { ip: [10, 3600] },
  "mfa-email-enable": { ip: [20, 900] },
  "mfa-email-proof": { ip: [10, 900] },
  "mfa-challenge": { ip: [30, 300] },
  register: { ip: [10, 3600], email: [5, 3600] },
  "resend-code": { ip: [10, 3600], email: [5, 3600] },
  "verify-email": { ip: [30, 900], email: [15, 900] },
  "forgot-password": { ip: [10, 3600], email: [5, 3600] },
  "reset-password": { ip: [20, 3600] },
  "mfa-setup": { ip: [20, 3600] },
  "mfa-enable": { ip: [20, 900] },
  "mfa-sms-setup": { ip: [10, 3600] },
  "mfa-sms-enable": { ip: [20, 900] },
  "mfa-sms-proof": { ip: [10, 900] },
  "mfa-disable": { ip: [20, 900] },
};

async function applyLimits(action, request, body) {
  const spec = LIMITS[action];
  if (!spec) return;
  if (spec.ip) await rateLimit(`auth:${action}:ip:${clientIp(request)}`, { limit: spec.ip[0], windowSeconds: spec.ip[1] });
  const mail = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  if (spec.email && mail) await rateLimit(`auth:${action}:email:${mail}`, { limit: spec.email[0], windowSeconds: spec.email[1] });
}

async function handle(request, params, httpMethod) {
  const { action } = await params;
  const handler = Object.prototype.hasOwnProperty.call(handlers, action) ? handlers[action] : null;
  if (!handler || (httpMethod === "GET") !== GET_ACTIONS.has(action)) {
    return Response.json({ error: { message: "Not found", code: "NOT_FOUND", status: 404 } }, { status: 404 });
  }
  try {
    if (httpMethod === "POST") assertSameOrigin(request);
    const body = httpMethod === "POST" ? await request.json().catch(() => ({})) : undefined;
    await applyLimits(action, request, body);
    const result = await handler(body);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

export function GET(request, { params }) {
  return handle(request, params, "GET");
}

export function POST(request, { params }) {
  return handle(request, params, "POST");
}
