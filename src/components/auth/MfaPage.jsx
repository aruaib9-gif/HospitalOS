"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { CheckCircle2, Loader2, LogIn, Mail, MessageSquare, ShieldCheck, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { AuthError, CodeInput, SubmitButton } from "@/components/auth/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi } from "@/lib/auth-client";
import { useAuth } from "@/lib/AuthContext";

// /mfa: the signed-in account's second factors. Any of:
//   - an authenticator app (6-digit code that changes every 30 seconds)
//   - a code emailed to the account's address
//   - text message to a mobile number
// With at least one on, every sign-in (password or Google) asks for a code.
export function MfaPage() {
  const { user, isLoadingAuth, navigateToLogin } = useAuth();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(null);
  // null | "totp-setup" | "sms-phone" | "sms-code" | "email-code" | "remove-totp" | "remove-sms" | "remove-email"
  const [step, setStep] = useState(null);
  const [setup, setSetup] = useState(null);
  const [qr, setQr] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneHint, setPhoneHint] = useState("");
  const [emailHint, setEmailHint] = useState("");
  // How the current "confirm it's you" code was sent: "sms" | "email" | "totp".
  const [proofVia, setProofVia] = useState("sms");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The sign-in behind this page ended (signed out in another tab, revoked, expired): every call
  // now fails, so the page says so and offers the way back instead of repeating the error.
  const [signedOut, setSignedOut] = useState(false);
  const fail = useCallback((err) => {
    if (err?.status === 401) setSignedOut(true);
    else setError(err.message);
  }, []);

  const load = useCallback(() => authApi.mfaStatus().then(setStatus).catch(fail), [fail]);

  useEffect(() => {
    if (isLoadingAuth) return;
    if (!user) {
      navigateToLogin();
      return;
    }
    load();
  }, [isLoadingAuth, user, navigateToLogin, load]);

  const reset = () => {
    setStep(null);
    setSetup(null);
    setCode("");
    setError("");
  };

  // Runs an async step with busy/error handling; `after` reloads status when the account changed.
  async function run(fn, { after = false } = {}) {
    setError("");
    setBusy(true);
    try {
      await fn();
      if (after) {
        reset();
        await Promise.all([load(), queryClient.invalidateQueries()]);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const startTotp = () =>
    run(async () => {
      const result = await authApi.mfaSetup();
      setSetup(result);
      setQr(await QRCode.toDataURL(result.otpauth_url, { margin: 1, width: 200 }));
      setCode("");
      setStep("totp-setup");
    });

  const sendPhoneCode = (e) => {
    e?.preventDefault();
    return run(async () => {
      const result = await authApi.smsSetup(phone);
      setPhoneHint(result.phone_hint);
      setCode("");
      setStep("sms-code");
    });
  };

  // Proves it's you by text when texts can be sent, else by email (stop-gap while no SMS
  // provider is set up).
  const startRemoveSms = () =>
    run(async () => {
      if (status.sms_available || !status.proof_methods?.includes("email")) {
        const result = await authApi.smsProof();
        setPhoneHint(result.phone_hint);
        setProofVia("sms");
      } else {
        const result = await authApi.emailProof();
        setEmailHint(result.email_hint);
        setProofVia("email");
      }
      setCode("");
      setStep("remove-sms");
    });

  const startEmail = () =>
    run(async () => {
      const result = await authApi.emailSetup();
      setEmailHint(result.email_hint);
      setProofVia("email");
      setCode("");
      setStep("email-code");
    });

  const startRemoveEmail = () =>
    run(async () => {
      const result = await authApi.emailProof();
      setEmailHint(result.email_hint);
      setProofVia("email");
      setCode("");
      setStep("remove-email");
    });

  const submit = (fn) => (e) => {
    e.preventDefault();
    return run(fn, { after: true });
  };

  const footer = (
    <Link href="/security" className="font-medium text-primary hover:underline">
      Back to my security
    </Link>
  );

  const cancel = (
    <button type="button" onClick={reset} className="block w-full text-center text-sm font-medium text-primary hover:underline">
      Cancel
    </button>
  );

  if (signedOut) {
    return (
      <AuthLayout icon={LogIn} title="Your sign-in has ended" subtitle="Sign in again to finish setting up two-factor authentication">
        <p className="text-sm text-muted-foreground">
          You were signed out, perhaps in another tab or window of this browser. Nothing was changed on your account. Any code
          we sent you can be ignored; you&rsquo;ll get a new one.
        </p>
        <Button type="button" onClick={navigateToLogin} className="mt-6 h-11 w-full">
          Sign in again
        </Button>
      </AuthLayout>
    );
  }

  if (!status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        {error ? <p className="text-sm text-destructive">{error}</p> : <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />}
      </div>
    );
  }

  if (step === "totp-setup" && setup) {
    return (
      <AuthLayout icon={Smartphone} title="Set up your authenticator" subtitle="Scan the code with Google Authenticator, Microsoft Authenticator or 1Password" footer={footer}>
        <AuthError>{error}</AuthError>
        <div className="flex flex-col items-center gap-3">
          {qr && <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-lg border border-border" />}
          <p className="text-center text-xs text-muted-foreground">Can&rsquo;t scan? Enter this key in the app:</p>
          <code className="select-all break-all rounded-md bg-muted px-3 py-2 text-center font-mono text-sm tracking-wider">
            {setup.secret.match(/.{1,4}/g).join(" ")}
          </code>
        </div>
        <form onSubmit={submit(() => authApi.mfaEnable(code))} className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mfa-setup-code">Code from the app</Label>
            <CodeInput id="mfa-setup-code" value={code} onChange={setCode} />
          </div>
          <SubmitButton busy={busy} busyLabel="Checking..." disabled={busy || code.length < 6}>
            Turn on authenticator app
          </SubmitButton>
          {cancel}
        </form>
      </AuthLayout>
    );
  }

  if (step === "sms-phone") {
    return (
      <AuthLayout icon={MessageSquare} title="Add your mobile number" subtitle="We'll text you a code to confirm it" footer={footer}>
        <AuthError>{error}</AuthError>
        <form onSubmit={sendPhoneCode} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mfa-phone">Mobile number</Label>
            <Input
              id="mfa-phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="0803 123 4567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-12"
              required
            />
            <p className="text-xs text-muted-foreground">Nigerian numbers can start with 0. For other countries include the + code.</p>
          </div>
          <SubmitButton busy={busy} busyLabel="Sending..." disabled={busy || phone.trim().length < 6}>
            Text me a code
          </SubmitButton>
          {cancel}
        </form>
      </AuthLayout>
    );
  }

  if (["sms-code", "email-code", "remove-sms", "remove-totp", "remove-email"].includes(step)) {
    const removing = step.startsWith("remove-");
    const via = step === "remove-totp" ? "totp" : step === "sms-code" ? "sms" : proofVia;
    const action = {
      "sms-code": () => authApi.smsEnable(code),
      "email-code": () => authApi.emailEnable(code),
      "remove-sms": () => authApi.mfaDisable("sms", code, proofVia),
      "remove-email": () => authApi.mfaDisable("email", code, "email"),
      "remove-totp": () => authApi.mfaDisable("totp", code),
    }[step];
    const resend = { "sms-code": sendPhoneCode, "email-code": startEmail, "remove-sms": startRemoveSms, "remove-email": startRemoveEmail }[step];
    const subtitle = {
      sms: `Sent to ${phoneHint || status.phone_hint}`,
      email: `We emailed a code to ${emailHint || status.email_hint}`,
      totp: "Enter the current code from your authenticator app",
    }[via];
    return (
      <AuthLayout
        icon={via === "sms" ? MessageSquare : via === "email" ? Mail : Smartphone}
        title={removing ? "Confirm it's you" : via === "email" ? "Enter the code we emailed" : "Enter the code we texted"}
        subtitle={subtitle}
        footer={footer}
      >
        <AuthError>{error}</AuthError>
        <form onSubmit={submit(action)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mfa-code">6-digit code</Label>
            <CodeInput id="mfa-code" value={code} onChange={setCode} />
          </div>
          <SubmitButton busy={busy} busyLabel="Checking..." variant={removing ? "destructive" : undefined} disabled={busy || code.length < 6}>
            {removing ? "Remove" : via === "email" ? "Turn on email codes" : "Turn on text messages"}
          </SubmitButton>
          {resend && (
            <button
              type="button"
              disabled={busy}
              onClick={resend}
              className="block w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50"
            >
              Send a new code
            </button>
          )}
          {cancel}
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={ShieldCheck}
      title={status.enabled ? "Two-factor authentication is on" : "Two-factor authentication"}
      subtitle={status.enabled ? "Sign-in asks for a code from one of your methods" : "Add a second step to sign-in"}
      footer={footer}
    >
      <AuthError>{error}</AuthError>
      <div className="space-y-3">
        <Row
          icon={Smartphone}
          title="Authenticator app"
          on={status.totp}
          detail={status.totp ? "A code from the app on your phone." : "Recommended: works without signal, and codes change every 30 seconds."}
        >
          {status.totp ? (
            <>
              <Button size="sm" variant="outline" onClick={startTotp} disabled={busy}>
                Move to a new phone
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setStep("remove-totp")} disabled={busy}>
                Remove
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={startTotp} disabled={busy}>
              Set up
            </Button>
          )}
        </Row>

        {(status.email_available || status.email) && (
          <Row
            icon={Mail}
            title="Email codes"
            on={status.email}
            detail={
              status.email
                ? `Codes are emailed to ${status.email_hint}.`
                : "A code is emailed to you at sign-in. Simple, but your email account must be secure."
            }
          >
            {status.email ? (
              <Button size="sm" variant="ghost" onClick={startRemoveEmail} disabled={busy}>
                Remove
              </Button>
            ) : (
              <Button size="sm" onClick={startEmail} disabled={busy}>
                Set up
              </Button>
            )}
          </Row>
        )}

        {(status.sms_available || status.sms) && (
          <Row
            icon={MessageSquare}
            title="Text message"
            on={status.sms}
            detail={status.sms ? `Codes are texted to ${status.phone_hint}.` : "A code is texted to your mobile number at sign-in."}
          >
            {status.sms ? (
              <>
                {status.sms_available && (
                  <Button size="sm" variant="outline" onClick={() => setStep("sms-phone")} disabled={busy}>
                    Change number
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={startRemoveSms} disabled={busy}>
                  Remove
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => setStep("sms-phone")} disabled={busy}>
                Set up
              </Button>
            )}
          </Row>
        )}
      </div>
      <p className="mt-5 text-center text-xs text-muted-foreground">
        Your facility may require a second factor before patient records can be opened. Lost your phone? An administrator can reset it.
      </p>
    </AuthLayout>
  );
}

function Row({ icon: Icon, title, on, detail, children }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            {title}
            {on && <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="On" />}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
          <div className="mt-3 flex flex-wrap gap-2">{children}</div>
        </div>
      </div>
    </div>
  );
}
