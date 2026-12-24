import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { getDb } from "@/server/db/store";
import { maskPhone, sendSms, smsProvider } from "@/server/sms";
import { sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";
import { verifyTotp } from "@/server/auth/totp";
import { AuthError } from "@/server/auth/users";

// Second factors: an authenticator app (TOTP), a phone that receives text-message codes, and/or
// codes emailed to the account's confirmed address. A user has MFA on while at least one method
// is enrolled.
//
// Stop-gap while no SMS provider is configured: an account whose only factor is text messages
// may use emailed codes instead (see emailCodesAllowed), so nobody is locked out.

const SMS_CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;

const sha256 = (v) => createHash("sha256").update(String(v)).digest("hex");
const same = (a, b) => {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && timingSafeEqual(x, y);
};

export function mfaMethods(user) {
  const methods = [];
  if (user?.mfa_secret) methods.push("totp");
  if (user?.mfa_email && user?.email_verified) methods.push("email");
  if (user?.mfa_phone) methods.push("sms");
  return methods;
}

// Emailed codes: enrolled, or standing in for text messages that can't be sent yet.
export function emailCodesAllowed(user) {
  if (!user?.email_verified || !user?.email) return false;
  return !!user.mfa_email || (!!user.mfa_phone && !smsProvider());
}

// The methods a sign-in (or a "prove it's you" step) may use, most convenient first.
export function signInMethods(user) {
  const methods = mfaMethods(user).filter((m) => m !== "email");
  if (emailCodesAllowed(user)) methods.splice(methods.includes("totp") ? 1 : 0, 0, "email");
  return methods;
}

// a••••@example.com
export function maskEmail(email) {
  const [local, domain] = String(email || "").split("@");
  if (!local || !domain) return "";
  return `${local[0]}${"•".repeat(Math.max(2, Math.min(local.length - 1, 6)))}@${domain}`;
}

export function mfaSummary(user) {
  return {
    enabled: mfaMethods(user).length > 0,
    methods: mfaMethods(user),
    totp: !!user?.mfa_secret,
    sms: !!user?.mfa_phone,
    email: !!user?.mfa_email,
    phone_hint: maskPhone(user?.mfa_phone),
    email_hint: maskEmail(user?.email),
    email_available: !!user?.email_verified,
    enabled_at: user?.mfa_enabled_at || "",
  };
}

// Sets mfa_enabled from the enrolled methods and mirrors it onto the person's staff profiles.
export async function refreshMfaState(userId, patch = {}) {
  const db = getDb();
  const current = await db.User.get(userId);
  const next = { ...current, ...patch };
  const enabled = mfaMethods(next).length > 0;
  const enabledAt = enabled ? next.mfa_enabled_at || new Date().toISOString() : "";
  const updated = await db.User.update(userId, { ...patch, mfa_enabled: enabled, mfa_enabled_at: enabledAt });
  await db.StaffProfile.updateMany({ user_id: userId }, { $set: { mfa_enrolled_at: enabledAt } });
  return updated;
}

// Stores a fresh 6-digit code (only its hash) and returns it. `purpose` separates sign-in codes
// from setup and proof codes, and text-message codes from emailed ones.
async function issueCode(user, purpose, destination) {
  const db = getDb();
  await db.AuthCode.deleteMany({ user_id: user.id, purpose });
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.AuthCode.create({
    user_id: user.id,
    purpose,
    phone: destination,
    code_hash: sha256(code),
    attempts: 0,
    expires_at: new Date(Date.now() + SMS_CODE_MINUTES * 60_000).toISOString(),
    expire_at: new Date(Date.now() + SMS_CODE_MINUTES * 60_000),
  });
  return code;
}

// Texts a 6-digit code.
export async function sendSmsCode(user, phone, purpose) {
  const code = await issueCode(user, purpose, phone);
  await sendSms(phone, `Your HospitalOS code is ${code}. It expires in ${SMS_CODE_MINUTES} minutes. Never share it.`);
}

const EMAIL_PURPOSE_TEXT = {
  email_login: "to finish signing in",
  email_setup: "to turn on email codes for two-step verification",
  email_proof: "to confirm a change to your two-step verification",
};

// Emails a 6-digit code to the account's own (confirmed) address.
export async function sendEmailCode(user, purpose) {
  const code = await issueCode(user, purpose, user.email);
  const doing = EMAIL_PURPOSE_TEXT[purpose] || "in HospitalOS";
  await sendEmail({
    to: user.email,
    subject: `${code} is your HospitalOS code`,
    ...renderEmail({
      preheader: `Enter it ${doing}. It expires in ${SMS_CODE_MINUTES} minutes.`,
      heading: purpose === "email_login" ? "Your sign-in code" : "Your verification code",
      paragraphs: [`Hello${user.full_name ? ` ${user.full_name.split(/\s+/)[0]}` : ""}, enter this code ${doing}.`],
      code,
      codeNote: `Expires in ${SMS_CODE_MINUTES} minutes · works once`,
      note:
        purpose === "email_login"
          ? "Never share this code: HospitalOS staff will never ask for it. If you didn't just try to sign in, someone may know your password. Change it now."
          : "Never share this code: HospitalOS staff will never ask for it. If you didn't ask for this, you can ignore this email.",
    }),
  });
}

// Checks a texted or emailed code; returns where it was sent.
export async function consumeCode(user, purpose, code) {
  const db = getDb();
  const [row] = await db.AuthCode.filter({ user_id: user.id, purpose }, { sort: "-created_date", limit: 1 });
  if (!row || row.expires_at < new Date().toISOString()) {
    throw new AuthError("That code has expired. Send a new one.", 400, "code_expired");
  }
  if ((row.attempts || 0) >= MAX_ATTEMPTS) throw new AuthError("Too many attempts. Send a new code.", 429, "too_many_attempts");
  if (!same(row.code_hash, sha256(String(code || "").trim()))) {
    await db.AuthCode.update(row.id, { attempts: (row.attempts || 0) + 1 });
    throw new AuthError("That code didn't work. Check it, or send a new one.", 400, "invalid_code");
  }
  await db.AuthCode.deleteMany({ user_id: user.id, purpose });
  return row.phone;
}

export const consumeSmsCode = consumeCode;

// Verifies a second-factor code for an enrolled method (sign-in, or proving it is you before a
// change). `smsPurpose` is "sms_login" or "sms_proof"; emailed codes use the matching email_*.
export async function verifyMfaCode(user, method, code, smsPurpose) {
  if (method === "email") {
    if (!emailCodesAllowed(user)) throw new AuthError("Email codes aren't set up for this account.", 400, "no_email");
    await consumeCode(user, smsPurpose.replace(/^sms_/, "email_"), code);
    return;
  }
  if (method === "sms") {
    if (!user.mfa_phone) throw new AuthError("No phone is set up for this account.", 400, "no_sms");
    await consumeSmsCode(user, smsPurpose, code);
    return;
  }
  if (!user.mfa_secret) throw new AuthError("No authenticator app is set up for this account.", 400, "no_totp");
  if (!verifyTotp(user.mfa_secret, code)) {
    throw new AuthError("That code didn't work. Use the current code from your authenticator app.", 400, "invalid_code");
  }
}
