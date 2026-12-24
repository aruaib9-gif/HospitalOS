"use client";

import { Lock, Mail, User, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { PasswordRequirements } from "@/components/auth/PasswordPolicy";
import { AuthError, AuthLink, CodeInput, SubmitButton } from "@/components/auth/parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi, useAuthConfig } from "@/lib/auth-client";
import { passwordRules, UNMET_POLICY_MESSAGE } from "@/lib/passwordPolicy";
import { safeReturnTo } from "@/lib/authReturnTo";

/**
 * The /register page: register → 6-digit email code → signed in. Registration alone does
 * not sign anyone in; the account is unverified until the code is confirmed.
 * A staff invitation links here with ?email= prefilled.
 */
export function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState("form");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rules = passwordRules(password);
  const config = useAuthConfig();

  useEffect(() => {
    const invited = new URLSearchParams(window.location.search).get("email");
    if (invited) setEmail(invited);
  }, []);

  async function register(e) {
    e.preventDefault();
    setError("");
    if (!rules.every((rule) => rule.met)) {
      setError(UNMET_POLICY_MESSAGE);
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setBusy(true);
    try {
      await authApi.register({ email, password, full_name: fullName });
      setStep("code");
    } catch (err) {
      setError(err.message || "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await authApi.verifyEmail(email, code);
      window.location.href = safeReturnTo();
    } catch (err) {
      setError(err.message || "That code didn't work.");
      setBusy(false);
    }
  }

  async function resend() {
    try {
      await authApi.resendCode(email);
      toast.success("We sent a new code.");
    } catch (err) {
      setError(err.message || "Could not send a new code.");
    }
  }

  if (step === "code") {
    return (
      <AuthLayout icon={Mail} title="Check your email" subtitle={<>Enter the 6-digit code we sent to <bdi className="break-words">{email}</bdi>.</>}>
        <AuthError>{error}</AuthError>
        <form onSubmit={verify} className="space-y-4">
          <CodeInput id="register-code" value={code} onChange={setCode} />
          <SubmitButton busy={busy} busyLabel="Verifying..." disabled={busy || code.length < 6}>
            Confirm email
          </SubmitButton>
          <button type="button" onClick={resend} className="block w-full text-center text-sm font-medium text-primary hover:underline">
            Send a new code
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout icon={UserPlus} title="Create your account" subtitle="Use the email address your facility invited">
      {config?.google && (
        <>
          <GoogleButton returnTo={safeReturnTo()} label="Sign up with Google" />
          <OrDivider />
        </>
      )}
      <AuthError>{error}</AuthError>
      <form onSubmit={register} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="register-name">Full name</Label>
          <div className="relative">
            <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="register-name" autoComplete="name" autoFocus placeholder="Dr Ada Okafor" value={fullName} onChange={(e) => setFullName(e.target.value)} className="h-12 pl-10" required />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="register-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 pl-10" required />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-password">Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="register-password" type="password" autoComplete="new-password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 pl-10" aria-describedby="register-password-requirements" required />
          </div>
          <PasswordRequirements id="register-password-requirements" rules={rules} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-confirm">Confirm password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="register-confirm" type="password" autoComplete="new-password" placeholder="••••••••" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-12 pl-10" required />
          </div>
        </div>
        <SubmitButton busy={busy} busyLabel="Creating account...">
          Create account
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account? <AuthLink to="/login">Sign in</AuthLink>
      </p>
    </AuthLayout>
  );
}
