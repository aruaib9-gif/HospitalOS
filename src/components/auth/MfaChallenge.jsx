"use client";

import { MessageSquare, ShieldCheck, Smartphone } from "lucide-react";
import { useState } from "react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { AuthError, CodeInput, SubmitButton } from "@/components/auth/parts";
import { Label } from "@/components/ui/label";
import { authApi } from "@/lib/auth-client";

// The second sign-in step: a code from the authenticator app, or one sent by text message.
// `challenge` is { mfa_token?, methods, phone_hint }; mfa_token is absent after Google sign-in
// (the server keeps it in a cookie). `onDone` runs once the session is set.
export function MfaChallenge({ challenge, onDone, onCancel }) {
  const methods = challenge.methods?.length ? challenge.methods : ["totp"];
  const [method, setMethod] = useState(methods[0]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function sendText() {
    setError("");
    setBusy(true);
    try {
      await authApi.sendMfaSms(challenge.mfa_token);
      setSent(true);
    } catch (err) {
      setError(err.message || "We couldn't send the text. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function switchTo(next) {
    setMethod(next);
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

  const sms = method === "sms";
  return (
    <AuthLayout
      icon={ShieldCheck}
      title="Two-step verification"
      subtitle={sms ? `We'll text a 6-digit code to ${challenge.phone_hint || "your phone"}` : "Enter the 6-digit code from your authenticator app"}
    >
      <AuthError>{error}</AuthError>
      {sms && !sent ? (
        <SubmitButton type="button" busy={busy} busyLabel="Sending..." onClick={sendText}>
          Text me a code
        </SubmitButton>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mfa-code">{sms ? "Code from the text message" : "Authentication code"}</Label>
            <CodeInput id="mfa-code" value={code} onChange={setCode} />
          </div>
          <SubmitButton busy={busy} busyLabel="Verifying..." disabled={busy || code.length < 6}>
            Verify
          </SubmitButton>
          {sms && (
            <button type="button" onClick={sendText} disabled={busy} className="block w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50">
              Send a new code
            </button>
          )}
        </form>
      )}
      <div className="mt-4 space-y-2">
        {methods.includes("sms") && !sms && (
          <button type="button" onClick={() => switchTo("sms")} className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-primary hover:underline">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Text me a code instead
          </button>
        )}
        {methods.includes("totp") && sms && (
          <button type="button" onClick={() => switchTo("totp")} className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-primary hover:underline">
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            Use my authenticator app instead
          </button>
        )}
        {onCancel && (
          <button type="button" onClick={onCancel} className="block w-full text-center text-sm font-medium text-muted-foreground hover:text-foreground">
            Back to sign in
          </button>
        )}
        <p className="pt-2 text-center text-xs text-muted-foreground">
          Lost your phone? Ask your facility administrator to reset your two-factor authentication.
        </p>
      </div>
    </AuthLayout>
  );
}
