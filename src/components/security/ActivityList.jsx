import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";

const LABELS = {
  sign_in: "Signed in",
  sign_in_failed: "Failed sign-in",
  sign_in_locked: "Account locked after failed sign-ins",
  session_revoked: "Session ended",
  unlock: "Account unlocked by an administrator",
  mfa_enroll: "Two-factor authentication enrolled",
  mfa_reset_request: "Recovery requested",
  mfa_reset_approve: "Recovery reviewed",
  mfa_reset_complete: "Two-factor authentication reset",
};

// The person's own trail: every sign-in, failure, reset and revocation.
export default function ActivityList({ events = [] }) {
  return (
    <Panel title="Recent security activity" meta={`${events.length} events`}>
      {events.length === 0 ? (
        <p className="px-5 py-6 text-[12px] text-muted-foreground">Nothing recorded yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5">
              <span
                className={
                  event.outcome === "denied"
                    ? "text-[12px] font-medium text-[hsl(var(--critical))]"
                    : "text-[12px] font-medium"
                }
              >
                {LABELS[event.action] || event.action}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">
                {event.detail}
              </span>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {formatDateTime(event.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}