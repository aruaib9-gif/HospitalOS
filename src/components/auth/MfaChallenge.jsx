"use client";

import { Mail, MessageSquare, ShieldCheck, Smartphone } from "lucide-react";
import { useState } from "react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { AuthError, CodeInput, SubmitButton } from "@/components/auth/parts";
import { Label } from "@/components/ui/label";
import { authApi } from "@/lib/auth-client";

// How each second-factor method is presented. Methods that send a code (email, text) start with
// a "send" button; the authenticator app goes straight to the code box.
const METHODS = {
  totp: {
    icon: Smartphone,
    subtitle: () => "Enter the 6-digit code from your authenticator app",
    label: "Authentication code",
    switchLabel: "Use my authenticator app instead",
  },
  email: {
    icon: Mail,
    subtitle: (c) => `We'll email a 6-digit code to ${c.email_hint || "your email address"}`,
    sentSubtitle: (c) => `We emailed a 6-digit code to ${c.email_hint || "your email address"}`,
    label: "Code from the email",
    sendLabel: "Email me a code",
    switchLabel: "Email me a code instead",
    send: (token) => authApi.sendMfaEmail(token),
    sendError: "We couldn't send the email. Try again.",
    hint: "It can take a minute to arrive. Check your spam folder too.",
  },
  sms: {
    icon: MessageSquare,
    subtitle: (c) => `We'll text a 6-digit code to ${c.phone_hint || "your phone"}`,
    sentSubtitle: (c) => `We texted a 6-digit code to ${c.phone_hint || "your phone"}`,
    label: "Code from the text message",
    sendLabel: "Text me a code",
    switchLabel: "Text me a code instead",
    send: (token) => authApi.sendMfaSms(token),
    sendError: "We couldn't send the text. Try again.",
  },
};

// The second sign-in step. `challenge` is { mfa_token?, methods, phone_hint, email_hint };
// mfa_token is absent after Google sign-in (the server keeps it in a cookie). `onDone` runs once
// the session is set.
export function MfaChallenge({ challenge, onDone, onCancel }) {
  const methods = (challenge.methods?.length ? challenge.methods : ["totp"]).filter((m) => METHODS[m]);
  const [method, setMethod] = useState(methods[0]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const info = METHODS[method];
  const sends = !!info.send;

  async function sendCode() {
    setError("");
    setBusy(true);
    try {
      await info.send(challenge.mfa_token);
      setSent(true);
      setCode("");
    } catch (err) {
      setError(err.message || info.sendError);
    } finally {
      setBusy(false);
    }
  }

  function switchTo(next) {
    setMethod(next);
    setSent(false);
    setCode("");
    setError("");
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await authApi.verifyMfa(challenge.mfa_token, code, method);
      onDone();
    } catch (err) {
      setError(err.message || "That code didn't work.");
      setCode("");
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      icon={ShieldCheck}
      title="Two-step verification"
      subtitle={sent && info.sentSubtitle ? info.sentSubtitle(challenge) : info.subtitle(challenge)}
    >
      <AuthError>{error}</AuthError>
      {sends && !sent ? (
        <SubmitButton type="button" busy={busy} busyLabel="Sending..." onClick={sendCode}>
          {info.sendLabel}
        </SubmitButton>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mfa-code">{info.label}</Label>
            <CodeInput id="mfa-code" value={code} onChange={setCode} />
            {info.hint && <p className="text-xs text-muted-foreground">{info.hint}</p>}
          </div>
          <SubmitButton busy={busy} busyLabel="Verifying..." disabled={busy || code.length < 6}>
            Verify
          </SubmitButton>
          {sends && (
            <button
              type="button"
              onClick={sendCode}
              disabled={busy}
              className="block w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50"
            >
              Send a new code
            </button>
          )}
        </form>
      )}
      <div className="mt-4 space-y-2">
        {methods
          .filter((m) => m !== method)
          .map((m) => {
            const Icon = METHODS[m].icon;
            return (
              <button
                key={m}
                type="button"
                onClick={() => switchTo(m)}
                className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {METHODS[m].switchLabel}
              </button>
            );
          })}
        {onCancel && (
          <button type="button" onClick={onCancel} className="block w-full text-center text-sm font-medium text-muted-foreground hover:text-foreground">
            Back to sign in
          </button>
        )}
        <p className="pt-2 text-center text-xs text-muted-foreground">
          Can&rsquo;t get a code? Ask your facility administrator to reset your two-factor authentication.
        </p>
      </div>
    </AuthLayout>
  );
}
