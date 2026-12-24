import "server-only";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { getDb } from "@/server/db/store";
import { appUrl, sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";

// Accounts: email + password, email verification by a 6-digit code, password reset by a
// one-time link, and an optional authenticator-app (TOTP) second factor.

const CODE_MINUTES = 10;
const RESET_MINUTES = 60;
const MAX_CODE_ATTEMPTS = 5;

export class AuthError extends Error {
  constructor(message, status = 400, code = "AUTH_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

// Mirrors src/lib/passwordPolicy.js, which shows the same rules in the forms.
export const PASSWORD_POLICY = { min_length: 8, max_length: 128, require_letter: true, require_digit: true };

export function checkPassword(password) {
  const value = String(password || "");
  if (value.length < PASSWORD_POLICY.min_length) {
    throw new AuthError(`Use at least ${PASSWORD_POLICY.min_length} characters.`, 400, "password_policy_violation");
  }
  if (value.length > PASSWORD_POLICY.max_length) {
    throw new AuthError(`Use at most ${PASSWORD_POLICY.max_length} characters.`, 400, "password_policy_violation");
  }
  if (!/\p{L}/u.test(value) || !/[0-9]/.test(value)) {
    throw new AuthError("Use at least one letter and one number.", 400, "password_policy_violation");
  }
}

export const hashPassword = (password) => bcrypt.hash(String(password), 12);

const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

function sameHash(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function findUserByEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const [user] = await getDb().User.filter({ email: normalized }, { limit: 1 });
  return user || null;
}

let dummyHash;

export async function verifyPassword(user, password) {
  if (!user?.password_hash) {
    // Same cost either way, so response time does not reveal whether the email exists.
    dummyHash ??= await bcrypt.hash("not-a-real-password", 12);
    await bcrypt.compare(String(password || ""), dummyHash);
    return false;
  }
  return bcrypt.compare(String(password || ""), user.password_hash);
}

// ---------------------------------------------------------------------------
// One-time email codes (sign-up verification)
// ---------------------------------------------------------------------------

async function issueCode(user, purpose) {
  const db = getDb();
  await db.AuthCode.deleteMany({ user_id: user.id, purpose });
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.AuthCode.create({
    user_id: user.id,
    email: user.email,
    purpose,
    code_hash: sha256(code),
    attempts: 0,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
    expire_at: new Date(Date.now() + CODE_MINUTES * 60_000), // TTL index removes it afterwards
  });
  return code;
}

async function consumeCode(user, purpose, code) {
  const db = getDb();
  const [row] = await db.AuthCode.filter({ user_id: user.id, purpose }, { sort: "-created_date", limit: 1 });
  if (!row || row.expires_at < new Date().toISOString()) {
    throw new AuthError("That code has expired. Request a new one.", 400, "code_expired");
  }
  if ((row.attempts || 0) >= MAX_CODE_ATTEMPTS) {
    throw new AuthError("Too many attempts. Request a new code.", 429, "too_many_attempts");
  }
  if (!sameHash(row.code_hash, sha256(String(code || "").trim()))) {
    await db.AuthCode.update(row.id, { attempts: (row.attempts || 0) + 1 });
    throw new AuthError("That code didn't work. Check it, or get a new one.", 400, "invalid_code");
  }
  await db.AuthCode.deleteMany({ user_id: user.id, purpose });
}

export async function sendVerificationCode(user) {
  const code = await issueCode(user, "verify_email");
  await sendEmail({
    to: user.email,
    subject: `${code} is your HospitalOS verification code`,
    ...renderEmail({
      preheader: `Confirm your email to finish creating your account. The code expires in ${CODE_MINUTES} minutes.`,
      heading: "Confirm your email",
      paragraphs: ["Welcome to HospitalOS. Enter this code to confirm your email address and finish creating your account."],
      code,
      codeNote: `Expires in ${CODE_MINUTES} minutes`,
      note: "If you didn't create a HospitalOS account, you can ignore this email: no account is created without this code.",
    }),
  });
}

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

export async function registerUser({ email, password, full_name }) {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new AuthError("Enter a valid email address.");
  checkPassword(password);
  const db = getDb();
  const existing = await findUserByEmail(normalized);
  if (existing?.email_verified) {
    // Includes accounts created with Google: they add a password through "Forgot password".
    throw new AuthError("An account with this email already exists. Sign in instead.", 409, "email_taken");
  }
  const fields = {
    email: normalized,
    full_name: String(full_name || "").trim().slice(0, 120),
    password_hash: await hashPassword(password),
  };
  const user = existing
    ? await db.User.update(existing.id, fields)
    : await db.User.create({ ...fields, email_verified: false, session_version: 1, mfa_enabled: false });
  await sendVerificationCode(user);
  return user;
}

export async function verifyEmail({ email, code }) {
  const user = await findUserByEmail(email);
  if (!user) throw new AuthError("That code didn't work. Check it, or get a new one.", 400, "invalid_code");
  if (user.email_verified) return user;
  await consumeCode(user, "verify_email", code);
  return getDb().User.update(user.id, { email_verified: true, email_verified_at: new Date().toISOString() });
}

export async function resendVerification({ email }) {
  const user = await findUserByEmail(email);
  // Say nothing about whether the address exists.
  if (user && !user.email_verified) await sendVerificationCode(user);
}

export async function requestPasswordReset({ email }) {
  const user = await findUserByEmail(email);
  if (!user || user.disabled) return;
  const db = getDb();
  await db.AuthCode.deleteMany({ user_id: user.id, purpose: "reset_password" });
  const token = randomBytes(32).toString("base64url");
  await db.AuthCode.create({
    user_id: user.id,
    email: user.email,
    purpose: "reset_password",
    code_hash: sha256(token),
    attempts: 0,
    expires_at: new Date(Date.now() + RESET_MINUTES * 60_000).toISOString(),
    expire_at: new Date(Date.now() + RESET_MINUTES * 60_000),
  });
  await sendEmail({
    to: user.email,
    subject: "Reset your HospitalOS password",
    ...renderEmail({
      preheader: `Set a new password. The link works once, for ${RESET_MINUTES} minutes.`,
      heading: "Reset your password",
      paragraphs: [
        `We received a request to reset the password for ${user.email}.`,
        `Choose a new password with the button below. The link works once, for ${RESET_MINUTES} minutes, and signs you out of every device.`,
      ],
      button: { label: "Set a new password", url: appUrl(`/reset-password?token=${token}`) },
      note: "Didn't ask for this? Ignore this email: your password stays the same and nobody can use this link without access to your inbox.",
    }),
  });
}

export async function resetPassword({ token, password }) {
  checkPassword(password);
  const db = getDb();
  const [row] = await db.AuthCode.filter({ purpose: "reset_password", code_hash: sha256(token) }, { limit: 1 });
  if (!row || row.expires_at < new Date().toISOString()) {
    throw new AuthError("This reset link has expired or was already used. Request a new one.", 400, "invalid_token");
  }
  await db.AuthCode.deleteMany({ user_id: row.user_id, purpose: "reset_password" });
  const user = await db.User.get(row.user_id);
  return db.User.update(user.id, {
    password_hash: await hashPassword(password),
    email_verified: true,
    // A new password ends every existing session.
    session_version: (user.session_version || 1) + 1,
  });
}

// ---------------------------------------------------------------------------
// Staff invitations and administrative resets
// ---------------------------------------------------------------------------

// Staff are pre-assigned by email (a StaffProfile without a user_id); the profile is claimed
// when that address signs in. The invitation is just the email pointing them at sign-up.
export async function inviteUser(email, { facility } = {}) {
  const normalized = normalizeEmail(email);
  const existing = await findUserByEmail(normalized);
  const path = existing?.email_verified ? "/login" : `/register?email=${encodeURIComponent(normalized)}`;
  await sendEmail({
    to: normalized,
    subject: `You've been invited to ${facility || "a facility"} on HospitalOS`,
    ...renderEmail({
      preheader: `You now have access to ${facility || "a facility"} on HospitalOS.`,
      heading: "You're invited to HospitalOS",
      paragraphs: [
        `You've been given access to ${facility || "a facility"} on HospitalOS, the hospital information system your team uses for patient records, queues, lab, pharmacy and billing.`,
        existing?.email_verified
          ? "Sign in with your existing HospitalOS account to get started."
          : `Create your account with this email address (${normalized}) to get started.`,
      ],
      button: { label: existing?.email_verified ? "Sign in" : "Create your account", url: appUrl(path) },
      note: "Not expecting this? You can ignore this email, or let the facility administrator know.",
    }),
  });
}

// An administrator's MFA reset: removes the authenticator and ends every session.
export async function resetUserMfa(userId) {
  if (!userId) return;
  const db = getDb();
  const user = await db.User.get(userId).catch(() => null);
  if (!user) return;
  await db.User.update(user.id, {
    mfa_enabled: false,
    mfa_secret: "",
    mfa_pending_secret: "",
    mfa_phone: "",
    mfa_email: false,
    mfa_enabled_at: "",
    session_version: (user.session_version || 1) + 1,
  });
}

export async function revokeAllSessions(userId) {
  const db = getDb();
  const user = await db.User.get(userId).catch(() => null);
  if (!user) return;
  await db.User.update(user.id, { session_version: (user.session_version || 1) + 1 });
}
