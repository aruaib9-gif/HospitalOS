import { useState } from "react";
import { Loader2 } from "lucide-react";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

const OPEN = ["awaiting_verification", "awaiting_approval"];
const TONE = {
  awaiting_verification: "warning",
  awaiting_approval: "warning",
  completed: "success",
  declined: "danger",
  cancelled: "neutral",
};

const LABEL = {
  awaiting_verification: "waiting for an administrator to check your identity",
  awaiting_approval: "identity checked, waiting for approval",
  completed: "completed — set up a new factor at your next sign-in",
  declined: "declined",
  cancelled: "cancelled",
};

// Lost phone or authenticator: the person asks, an administrator checks identity
// in person or on a video call, a second administrator approves, and the reset
// ends every session. No administrator ever sees a password, secret or code.
export default function RecoveryPanel({ recovery = [], onRequest, onCancel, busy, error }) {
  const [reason, setReason] = useState("");
  const [contact, setContact] = useState("");
  const open = recovery.find((r) => OPEN.includes(r.status));

  return (
    <Panel title="Lost phone or authenticator" meta="administrator assisted">
      <div className="space-y-3 px-5 py-4">
        {error && (
          <p className="rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3 py-2 text-[12px] text-[hsl(var(--critical))]">
            {error}
          </p>
        )}

        {open ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={TONE[open.status] || "warning"}>{LABEL[open.status]}</StatusPill>
              <span className="text-[11px] text-muted-foreground">
                Requested {formatDateTime(open.requested_at)}
              </span>
            </div>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Take your staff ID to a hospital administrator. They will check who you are, and a second
              administrator approves the reset. Your sessions end and you set up a new factor when you
              sign in again.
            </p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onCancel(open.id)}>
              {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
              Withdraw request
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              If you still have a backup way in, use it. Otherwise ask an administrator to reset your
              second factor. This never resets your password, and nobody will ask you for a code.
            </p>
            <Field label="What happened" htmlFor="recovery-reason">
              <textarea
                id="recovery-reason"
                className={inputClass}
                rows={2}
                maxLength={400}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Lost my phone on the ward round"
              />
            </Field>
            <Field label="How to reach you" htmlFor="recovery-contact" hint="Optional">
              <input
                id="recovery-contact"
                className={inputClass}
                maxLength={160}
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                placeholder="Extension 214, or at the front desk until 4pm"
              />
            </Field>
            <Button
              size="sm"
              disabled={busy || reason.trim().length < 5}
              onClick={() => onRequest({ reason: reason.trim(), contact_note: contact.trim() })}
            >
              {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
              Request a reset
            </Button>
          </div>
        )}

        {recovery.length > 0 && (
          <div className="space-y-1 border-t border-border pt-3">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Recent requests
            </p>
            {recovery.map((r) => (
              <p key={r.id} className="text-[11.5px] text-muted-foreground">
                {formatDateTime(r.requested_at)} · {LABEL[r.status] || r.status}
                {r.decline_reason ? ` · ${r.decline_reason}` : ""}
              </p>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}