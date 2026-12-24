import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { MfaChallenge } from "@/components/auth/MfaChallenge";
import Button from "@/components/ui-kit/Button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { authApi, useAuthConfig } from "@/lib/auth-client";

// Shown over the workspace after the idle timeout. The page underneath stays
// mounted, so unsaved work survives the unlock.
export default function LockScreen({ email, onUnlock, onSignOut, onForgot }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const config = useAuthConfig();

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await authApi.login(email, password);
      setPassword("");
      setBusy(false);
      if (result.mfa_required) {
        setChallenge(result);
        return;
      }
      onUnlock();
    } catch (err) {
      setError(err.message || "That password did not work.");
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
        <MfaChallenge
          challenge={challenge}
          onDone={() => {
            setChallenge(null);
            onUnlock();
          }}
          onCancel={() => setChallenge(null)}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/95 px-4 backdrop-blur-sm">
      <form onSubmit={submit} className="w-full max-w-[340px] space-y-4 session-record-block">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary">
            <Lock className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div>
            <p className="font-heading text-[15px] font-semibold">Workspace locked</p>
            <p className="text-[11.5px] text-muted-foreground">
              Idle timeout. Your unsaved work is still here.
            </p>
          </div>
        </div>

        {error && (
          <div className="space-y-1 rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3 py-2">
            <p className="text-[12px] text-[hsl(var(--critical))]">{error}</p>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="unlock-password">Password for {email}</Label>
          <Input
            id="unlock-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-11"
            required
          />
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {busy ? "Unlocking..." : "Unlock"}
        </Button>

        {config?.google && (
          <div className="space-y-1">
            <GoogleButton
              returnTo={typeof window === "undefined" ? "/" : window.location.pathname + window.location.search}
              className="h-11 w-full text-sm font-medium"
              label="Unlock with Google"
            />
            <p className="text-center text-[11px] text-muted-foreground">Google reloads the page: save your work first.</p>
          </div>
        )}

        <div className="flex items-center justify-between pt-0.5">
          <button
            type="button"
            onClick={onForgot}
            className="text-[12px] font-medium text-primary hover:underline"
          >
            Forgot password?
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="text-[12px] font-medium text-muted-foreground hover:text-foreground"
          >
            Sign out instead
          </button>
        </div>
      </form>
    </div>
  );
}