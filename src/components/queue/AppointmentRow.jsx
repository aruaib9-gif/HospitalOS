import { formatTime } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";
import Button from "@/components/ui-kit/Button";

const TONE = {
  booked: "info",
  confirmed: "info",
  arrived: "warning",
  completed: "success",
  cancelled: "neutral",
  no_show: "danger",
};

export default function AppointmentRow({ appointment, onStatus, busy }) {
  const a = appointment;
  const open = a.status === "booked" || a.status === "confirmed";

  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <span className="w-12 shrink-0 font-mono text-[12px] tnum text-foreground">
        {formatTime(a.scheduled_at)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-foreground">{a.patient_name}</p>
        <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
          {a.mrn} · {a.age ?? "—"} yrs · {a.sex} · {a.clinician_name || "unassigned"}
          {a.overbook_reason ? " · overbooked" : ""}
        </p>
      </div>
      <StatusPill tone={TONE[a.status] || "neutral"}>{a.status.replace(/_/g, " ")}</StatusPill>
      {open && (
        <div className="flex items-center gap-1.5">
          <Button size="sm" onClick={() => onStatus(a, "checkin")} disabled={busy}>
            Check in
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onStatus(a, "no_show")} disabled={busy}>
            No show
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onStatus(a, "cancelled")} disabled={busy}>
            Cancel
          </Button>
        </div>
      )}
      {a.status === "arrived" && (
        <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
          in queue
        </span>
      )}
    </li>
  );
}