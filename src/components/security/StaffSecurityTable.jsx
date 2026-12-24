import { Loader2 } from "lucide-react";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

// Who has a second factor, who does not, and who is locked out right now.
export default function StaffSecurityTable({ staff = [], onUnlock, busyId }) {
  const enrolled = staff.filter((s) => s.mfa_enrolled_at).length;
  const locked = staff.filter((s) => s.locked_until).length;

  return (
    <Panel
      title="Staff security"
      meta={`${enrolled}/${staff.length} enrolled · ${locked} locked`}
    >
      {staff.length === 0 ? (
        <p className="px-5 py-6 text-[12px] text-muted-foreground">No staff accounts yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {staff.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium">{person.full_name}</p>
                <p className="truncate font-mono text-[10.5px] text-muted-foreground">
                  {person.user_email} · {person.staff_role}
                  {person.last_sign_in_at ? ` · last in ${formatDateTime(person.last_sign_in_at)}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {person.mfa_enrolled_at ? (
                  <StatusPill tone="success">MFA on</StatusPill>
                ) : (
                  <StatusPill tone={person.mfa_mandatory ? "danger" : "warning"}>
                    {person.mfa_mandatory ? "MFA missing (required)" : "MFA missing"}
                  </StatusPill>
                )}
                {!person.is_active && <StatusPill tone="neutral">deactivated</StatusPill>}
                {person.locked_until && (
                  <StatusPill tone="danger">locked until {formatDateTime(person.locked_until)}</StatusPill>
                )}
              </div>

              {person.locked_until && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === person.id}
                  onClick={() => onUnlock(person)}
                >
                  {busyId === person.id && (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  )}
                  Unlock
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}