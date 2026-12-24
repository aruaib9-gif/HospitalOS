"use client";

import { Lock, LogIn, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { MfaChallenge } from "@/components/auth/MfaChallenge";
import { AuthError, AuthLink, CodeInput, SubmitButton } from "@/components/auth/parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GOOGLE_ERRORS, authApi, useAuthConfig } from "@/lib/auth-client";
import { safeReturnTo } from "@/lib/authReturnTo";

// The /login page. ?returnTo= is where the visitor goes after signing in.
export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  // An account whose email was never confirmed gets a fresh code instead of a session.
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState("");
  const config = useAuthConfig();

  // Back from Google: ?error= explains a failure; ?mfa=1 means a second factor is due (the
  // pending sign-in is held in a cookie, so no token is passed around in the URL).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const failure = params.get("error");
    if (failure) setError(GOOGLE_ERRORS[failure] || GOOGLE_ERRORS.google_failed);
    if (params.get("reason") === "ended") {
      setNotice("Your session has ended. Sign in again to continue.");
    } else if (params.get("signedOut") === "1") {
      setNotice("You've been signed out.");
      // Signed out while the server was unreachable: finish ending the session on the server as
      // soon as the connection is back, so the cookie left in this browser stops working.
      if (params.get("offline") === "1") {
        setNotice("You're signed out on this computer. Finishing sign-out on the server…");
        const finishSignOut = () =>
          fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: "{}",
          })
            .then((res) => {
              if (!res.ok) throw new Error(String(res.status));
              setNotice("You've been signed out.");
              window.removeEventListener("online", finishSignOut);
              window.history.replaceState(null, "", "/login?signedOut=1");
            })
            .catch(() => {});
        finishSignOut();
        window.addEventListener("online", finishSignOut);
      }
    }
    if (params.get("mfa") === "1") {
      authApi
        .mfaChallenge()
        .then((challenge) => setMfaChallenge(challenge))
        .catch((err) => setError(err.message || "That sign-in expired. Sign in again."));
    }
  }, []);

  // A hard navigation: the app starts over with the new session.
  const finish = () => {
    window.location.href = safeReturnTo();
  };

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await authApi.login(email, password);
      if (result.mfa_required) {
        setMfaChallenge(result);
        setBusy(false);
        return;
      }
      finish();
    } catch (err) {
      setBusy(false);
      if (err.code === "email_unverified") {
        setVerifying(true);
        return;
      }
      // The server counts failures; repeated ones lock the staff account for a while.
      setError(err.message || "Invalid email or password");
    }
  }

  async function verify(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await authApi.verifyEmail(email, code);
      finish();
    } catch (err) {
      setError(err.message || "That code didn't work.");
      setBusy(false);
    }
  }

  if (mfaChallenge) {
    return <MfaChallenge challenge={mfaChallenge} onDone={finish} onCancel={() => setMfaChallenge(null)} />;
  }

  if (verifying) {
    return (
      <AuthLayout icon={Mail} title="Confirm your email" subtitle={<>Enter the 6-digit code we sent to <bdi className="break-words">{email}</bdi>.</>}>
        <AuthError>{error}</AuthError>
        <form onSubmit={verify} className="space-y-4">
          <CodeInput id="login-code" value={code} onChange={setCode} />
          <SubmitButton busy={busy} busyLabel="Verifying..." disabled={busy || code.length < 6}>
            Confirm and sign in
          </SubmitButton>
          <button type="button" onClick={() => authApi.resendCode(email).catch(() => {})} className="block w-full text-center text-sm font-medium text-primary hover:underline">
            Send a new code
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout icon={LogIn} title="Welcome back" subtitle="Sign in to HospitalOS">
      {config?.google && (
        <>
          <GoogleButton returnTo={safeReturnTo()} />
          <OrDivider />
        </>
      )}
      {notice && !error && (
        <div role="status" className="mb-4 rounded-lg bg-primary/10 p-3 text-sm text-primary">
          {notice}
        </div>
      )}
      <AuthError>{error}</AuthError>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="login-email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="login-email" type="email" autoComplete="email" autoFocus placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 pl-10" required />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            <AuthLink to="/forgot-password" className="text-xs text-primary hover:underline">
              Forgot password?
            </AuthLink>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="login-password" type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 pl-10" required />
          </div>
        </div>
        <SubmitButton busy={busy} busyLabel="Signing in...">
          Sign in
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Invited to a facility?{" "}
        <AuthLink to="/register">Create your account</AuthLink>
      </p>
    </AuthLayout>
  );
}
