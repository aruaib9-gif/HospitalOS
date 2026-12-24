"use client";

import { useEffect, useState } from "react";
import { postJson } from "@/lib/rpc";

// Browser calls to /api/auth/<action> (src/app/api/auth/[action]/route.js).

async function getJson(path) {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(payload?.error?.message || "Request failed"), { status: response.status, code: payload?.error?.code });
  }
  return payload;
}

export const authApi = {
  config: () => getJson("/api/auth/config"),
  login: (email, password) => postJson("/api/auth/login", { email, password }),
  // mfaToken is omitted after Google sign-in: the server reads it from a cookie.
  mfaChallenge: (mfaToken) => postJson("/api/auth/mfa-challenge", { mfa_token: mfaToken }),
  sendMfaSms: (mfaToken) => postJson("/api/auth/mfa-send-sms", { mfa_token: mfaToken }),
  sendMfaEmail: (mfaToken) => postJson("/api/auth/mfa-send-email", { mfa_token: mfaToken }),
  verifyMfa: (mfaToken, code, method) => postJson("/api/auth/mfa-verify", { mfa_token: mfaToken, code, method }),
  register: ({ email, password, full_name }) => postJson("/api/auth/register", { email, password, full_name }),
  verifyEmail: (email, code) => postJson("/api/auth/verify-email", { email, code }),
  resendCode: (email) => postJson("/api/auth/resend-code", { email }),
  forgotPassword: (email) => postJson("/api/auth/forgot-password", { email }),
  resetPassword: (token, password) => postJson("/api/auth/reset-password", { token, password }),
  logout: () => postJson("/api/auth/logout", {}),
  mfaStatus: () => getJson("/api/auth/mfa-status"),
  mfaSetup: () => postJson("/api/auth/mfa-setup", {}),
  mfaEnable: (code) => postJson("/api/auth/mfa-enable", { code }),
  smsSetup: (phone) => postJson("/api/auth/mfa-sms-setup", { phone }),
  smsEnable: (code) => postJson("/api/auth/mfa-sms-enable", { code }),
  smsProof: () => postJson("/api/auth/mfa-sms-proof", {}),
  emailSetup: () => postJson("/api/auth/mfa-email-setup", {}),
  emailEnable: (code) => postJson("/api/auth/mfa-email-enable", { code }),
  emailProof: () => postJson("/api/auth/mfa-email-proof", {}),
  mfaDisable: (method, code, proof) => postJson("/api/auth/mfa-disable", { method, code, proof }),
};

// Full-page redirect into Google sign-in, coming back to `returnTo`.
export function signInWithGoogle(returnTo = "/dashboard") {
  const search = returnTo && returnTo !== "/dashboard" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
  window.location.href = `/api/auth/google/start${search}`;
}

// What the sign-in pages may offer ({ google, sms, password_policy }); null while loading.
export function useAuthConfig() {
  const [config, setConfig] = useState(null);
  useEffect(() => {
    let live = true;
    authApi
      .config()
      .then((c) => live && setConfig(c))
      .catch(() => live && setConfig({ google: false, sms: false }));
    return () => {
      live = false;
    };
  }, []);
  return config;
}

// Messages for ?error= codes the Google callback sends back to /login.
export const GOOGLE_ERRORS = {
  google_unavailable: "Google sign-in is not set up on this server.",
  google_cancelled: "Google sign-in was cancelled.",
  google_state: "That Google sign-in expired. Try again.",
  google_unverified: "Your Google account's email address is not verified.",
  google_domain: "Sign in with your organisation's Google account.",
  google_conflict: "This email is linked to a different Google account.",
  account_disabled: "This account is disabled.",
  rate_limited: "Too many attempts. Wait a moment and try again.",
  google_failed: "Google sign-in did not complete. Try again.",
  google_exchange: "Google sign-in did not complete. Try again.",
  google_nonce: "Google sign-in did not complete. Try again.",
};
