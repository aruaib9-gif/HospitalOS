import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { getDb } from "@/server/db/store";
import { maskPhone, sendSms } from "@/server/sms";
import { verifyTotp } from "@/server/auth/totp";
import { AuthError } from "@/server/auth/users";

// Second factors: an authenticator app (TOTP) and/or a phone that receives text-message codes.
// A user has MFA on while at least one method is enrolled.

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
  if (user?.mfa_phone) methods.push("sms");
  return methods;
}

export function mfaSummary(user) {
  return {
    enabled: mfaMethods(user).length > 0,
    methods: mfaMethods(user),
    totp: !!user?.mfa_secret,
    sms: !!user?.mfa_phone,
    phone_hint: maskPhone(user?.mfa_phone),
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

// Texts a 6-digit code. `purpose` separates sign-in codes from setup and proof codes.
export async function sendSmsCode(user, phone, purpose) {
  const db = getDb();
  await db.AuthCode.deleteMany({ user_id: user.id, purpose });
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.AuthCode.create({
    user_id: user.id,
    purpose,
    phone,
    code_hash: sha256(code),
    attempts: 0,
    expires_at: new Date(Date.now() + SMS_CODE_MINUTES * 60_000).toISOString(),
    expire_at: new Date(Date.now() + SMS_CODE_MINUTES * 60_000),
  });
  await sendSms(phone, `Your HospitalOS code is ${code}. It expires in ${SMS_CODE_MINUTES} minutes. Never share it.`);
}

// Checks a texted code; returns the phone it was sent to.
export async function consumeSmsCode(user, purpose, code) {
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

// Verifies a second-factor code for an enrolled method (sign-in, or proving it is you before a change).
export async function verifyMfaCode(user, method, code, smsPurpose) {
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
