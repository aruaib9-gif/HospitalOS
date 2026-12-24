import Link from "next/link";
import { AlertTriangle, Clock } from "lucide-react";
import { waitLabel } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";
import Button from "@/components/ui-kit/Button";

const PRIORITY_BAR = {
  red: "border-l-[hsl(var(--critical))] bg-[hsl(var(--critical))]/[0.05]",
  orange: "border-l-[hsl(var(--warning))] bg-[hsl(var(--warning))]/[0.05]",
  yellow: "border-l-[hsl(var(--warning))]/60 bg-[hsl(var(--warning))]/[0.03]",
  green: "border-l-[hsl(var(--success))] bg-transparent",
  blue: "border-l-border bg-transparent",
};

const PRIORITY_TONE = {
  red: "danger",
  orange: "warning",
  yellow: "warning",
  green: "success",
  blue: "neutral",
};

export default function DoctorQueueRow({ row, onAction, busy }) {
  const triage = row.triage;
  const urgent = (row.priority_level || 4) <= 2;

  return (
    <li className={`border-l-2 px-4 py-3 ${PRIORITY_BAR[row.priority_label] || PRIORITY_BAR.green}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-[86px] shrink-0">
          <p className="font-mono text-[12px] font-medium tnum text-foreground">{row.ticket_number}</p>
          <StatusPill tone={PRIORITY_TONE[row.priority_label] || "neutral"}>
            {row.priority_label || "green"}
          </StatusPill>
        </div>

        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-foreground">
            {row.patient_name}
            <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
              {row.age ?? "—"} yrs · {row.sex}
            </span>
            {row.restricted && (
              <span className="rounded-full bg-[hsl(var(--critical))]/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-[hsl(var(--critical))]">
                restricted
              </span>
            )}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
            {row.chief_complaint || "No complaint recorded"}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {triage && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] tnum ${
                  urgent
                    ? "bg-[hsl(var(--critical))]/10 text-[hsl(var(--critical))]"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                EWS {triage.early_warning_score}
              </span>
            )}
            {triage?.observations?.slice(0, 4).map((o) => (
              <span key={o.code} className="font-mono text-[10px] text-muted-foreground tnum">
                {o.display.split(" ")[0]} {o.value}
                {o.unit === "%" ? "%" : ""}
                {o.abnormal && <span className="ml-0.5 text-[hsl(var(--critical))]">•</span>}
              </span>
            ))}
            {row.breach && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[hsl(var(--critical))]/10 px-1.5 py-0.5 text-[10px] font-medium text-[hsl(var(--critical))]">
                <AlertTriangle className="h-3 w-3" strokeWidth={2} /> waiting {waitLabel(row.triaged_at)}
              </span>
            )}
          </div>
          {row.allergies?.length > 0 && (
            <p className="mt-1 text-[10.5px] font-medium text-[hsl(var(--critical))]">
              Allergies: {row.allergies.join(", ")}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-muted-foreground tnum">
            <Clock className="h-3 w-3" strokeWidth={1.75} />
            {waitLabel(row.triaged_at || row.checked_in_at)}
          </span>
          {row.status === "called" && (
            <Button size="sm" onClick={() => onAction(row, "in_consultation")} disabled={busy}>
              Start
            </Button>
          )}
          {row.status === "in_consultation" && (
            <div className="flex flex-wrap justify-end gap-1">
              <Button size="sm" onClick={() => onAction(row, "done", "completed")} disabled={busy}>
                Complete
              </Button>
              <Button size="sm" variant="outline" onClick={() => onAction(row, "done", "referred")} disabled={busy}>
                Refer
              </Button>
            </div>
          )}
          {row.status === "waiting_doctor" && (
            <Button size="sm" variant="ghost" onClick={() => onAction(row, "left_unseen")} disabled={busy}>
              Left unseen
            </Button>
          )}
          {row.encounter_id && ["called", "in_consultation"].includes(row.status) && (
            <Link
              href={`/encounters/${row.encounter_id}`}
              className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-primary underline"
            >
              open chart
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}