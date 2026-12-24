"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import MfaStatusCard from "@/components/security/MfaStatusCard";
import SessionRow from "@/components/security/SessionRow";
import RecoveryPanel from "@/components/security/RecoveryPanel";
import ActivityList from "@/components/security/ActivityList";
import { useMySecurity } from "@/lib/hospital/queries";
import { attestMfa } from "@/lib/hospital/org";
import {
  cancelRecovery,
  requestRecovery,
  revokeMySession,
  revokeOtherSessions,
} from "@/lib/hospital/security";


function MySecurityPage() {
  const { data, isLoading, error } = useMySecurity();
  const queryClient = useQueryClient();
  const attest = useAction(attestMfa);
  const request = useAction(requestRecovery);
  const cancel = useAction(cancelRecovery);
  const revoke = useAction(revokeMySession);
  const revokeOthers = useAction(revokeOtherSessions);
  const [busy, setBusy] = useState(false);
  const [busySession, setBusySession] = useState("");
  const [formError, setFormError] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "security"] });

  const currentSessionId =
    typeof window === "undefined" ? "" : window.sessionStorage.getItem("hos.session") || "";

  async function run(task, success) {
    setBusy(true);
    setFormError("");
    try {
      await task();
      await refresh();
      if (success) toast.success(success);
    } catch (err) {
      setFormError(err.message || "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeOne(sessionId) {
    setBusySession(sessionId);
    try {
      await revoke({ data: { id: sessionId } });
      await refresh();
      toast.success("That session has ended.");
    } catch (err) {
      toast.error(err.message || "Could not end that session.");
    } finally {
      setBusySession("");
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[900px] px-5 py-7">
        <p className="text-[12.5px] text-muted-foreground">Loading your security settings…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[900px] px-5 py-7">
        <ErrorNote error={error} />
      </div>
    );
  }

  const active = data.sessions.filter((s) => s.status === "active");
  const past = data.sessions.filter((s) => s.status !== "active");

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-4 px-5 py-7">
      <PageHeader
        eyebrow="Account"
        title="My security"
        description="Your second factor, the devices signed in as you, and everything the system has recorded about this account."
      />

      <MfaStatusCard mfa={data.mfa} policy={data.policy} />

      {!data.mfa.enrolled_at && (
        <Panel title="Finished setting it up?" meta="confirm">
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <p className="min-w-[220px] flex-1 text-[12px] leading-relaxed text-muted-foreground">
              Turning on an authenticator app or text messages at /mfa records it here automatically. If you set
              it up before this facility added you, confirm it here.
            </p>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => run(() => attest(), "Enrolment recorded.")}
            >
              {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
              Confirm enrolment
            </Button>
          </div>
        </Panel>
      )}

      <Panel
        title="Signed-in devices"
        meta={`${active.length} active`}
        action={
          active.length > 1 ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(
                  () => revokeOthers({ data: { keepSessionId: currentSessionId } }),
                  "Every other device has been signed out.",
                )
              }
            >
              Sign out other devices
            </Button>
          ) : null
        }
      >
        {active.length === 0 ? (
          <p className="px-5 py-6 text-[12px] text-muted-foreground">No open sessions.</p>
        ) : (
          <ul className="divide-y divide-border">
            {active.map((session) => (
              <li key={session.id}>
                <SessionRow
                  session={session}
                  isCurrent={session.id === currentSessionId}
                  onRevoke={session.id === currentSessionId ? undefined : revokeOne}
                  busy={busySession === session.id}
                />
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">
          A session ends after {data.policy.absolute_session_hours} hours at most, and the workspace
          locks after {data.policy.idle_timeout_minutes} minutes of no activity.
        </p>
        {past.length > 0 && (
          <div className="border-t border-border px-5 py-2.5">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Recently ended
            </p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {past.length} earlier session{past.length === 1 ? "" : "s"} ended or were revoked.
            </p>
          </div>
        )}
      </Panel>

      <RecoveryPanel
        recovery={data.recovery}
        busy={busy}
        error={formError}
        onRequest={(payload) =>
          run(() => request({ data: payload }), "Request sent to your administrators.")
        }
        onCancel={(id) => run(() => cancel({ data: { id } }), "Request withdrawn.")}
      />

      <ActivityList events={data.events} />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>My security · HospitalOS</title>
      <MySecurityPage />
    </>
  );
}
