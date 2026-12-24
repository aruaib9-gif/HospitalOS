import Link from "next/link";
import { AlertTriangle, History, ShieldAlert } from "lucide-react";
import { ageFrom } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";

const STATUS_TONE = {
  waiting: "warning",
  in_consultation: "info",
  awaiting_results: "primary",
  completed: "success",
  cancelled: "neutral",
};

const TRIAGE_TONE = { emergency: "danger", urgent: "warning", routine: "neutral" };

export default function PatientBanner({ banner, encounter, allergies, breakGlass }) {
  if (!banner) return null;
  const items = allergies?.items || [];
  const known = items.filter((a) => !a.nka);

  return (
    <div className="sticky top-0 z-20 -mx-4 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-9 lg:px-9">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-primary tnum">
          {banner.mrn}
        </span>
        <span className="text-[14px] font-semibold tracking-[-0.01em]">{banner.name}</span>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
          {ageFrom(banner.birth_date) ?? "—"} yrs · {banner.sex || "sex not recorded"}
        </span>

        {!allergies ? null : allergies.recorded ? (
          allergies.nka ? (
            <StatusPill tone="success">No known allergies</StatusPill>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--critical))]/10 px-2 py-0.5 text-[10.5px] font-medium text-[hsl(var(--critical))]">
              <AlertTriangle className="h-3 w-3" strokeWidth={2.4} />
              {known.length} allerg{known.length === 1 ? "y" : "ies"}:{" "}
              {known.map((a) => a.substance).join(", ")}
            </span>
          )
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--warning))]/12 px-2 py-0.5 text-[10.5px] font-medium text-[hsl(var(--warning))]">
            <AlertTriangle className="h-3 w-3" strokeWidth={2.4} />
            Allergy status not recorded
          </span>
        )}

        {encounter && (
          <>
            <StatusPill tone={STATUS_TONE[encounter.status] || "neutral"}>
              {String(encounter.status).replace(/_/g, " ")}
            </StatusPill>
            <StatusPill tone={TRIAGE_TONE[encounter.triage] || "neutral"}>
              {encounter.triage} triage
            </StatusPill>
          </>
        )}

        {breakGlass && (
          <StatusPill tone="danger">
            <ShieldAlert className="h-3 w-3" strokeWidth={2.4} /> Break-glass
          </StatusPill>
        )}

        <span className="ml-auto flex items-center gap-3">
          {banner.restricted && <StatusPill tone="danger">Restricted</StatusPill>}
          <Link
            href={`/patients/${banner.id}`}
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
          >
            Chart
          </Link>
          <Link
            href={`/patients/${banner.id}/timeline`}
            className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
          >
            <History className="h-3 w-3" strokeWidth={2} />
            Timeline
          </Link>
        </span>
      </div>
    </div>
  );
}