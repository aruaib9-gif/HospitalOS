import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/hospital/format";

const TONES = {
  neutral: "text-foreground",
  warning: "text-[hsl(var(--warning))]",
  danger: "text-[hsl(var(--critical))]",
  success: "text-[hsl(var(--success))]",
};

function Cell({ label, value, tone = "neutral" }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <p className={cn("mt-1.5 font-heading text-[22px] font-semibold leading-none tnum", TONES[tone])}>
        {value}
      </p>
    </div>
  );
}

export default function PlatformKpis({ counts, money }) {
  const c = counts || {};
  const m = money || {};
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Cell label="Facilities" value={c.facilities ?? "—"} />
      <Cell label="Active" value={c.active ?? "—"} tone="success" />
      <Cell
        label="Awaiting approval"
        value={c.pending ?? "—"}
        tone={c.pending ? "warning" : "neutral"}
      />
      <Cell label="Suspended" value={c.suspended ?? "—"} tone={c.suspended ? "danger" : "neutral"} />
      <Cell label="Paying facilities" value={m.paying ?? "—"} />
      <Cell label="Monthly recurring" value={formatMoney(m.mrr || 0)} />
      <Cell label="On trial" value={m.trialing ?? "—"} />
      <Cell
        label="Past due / grace"
        value={m.pastDue ?? "—"}
        tone={m.pastDue ? "warning" : "neutral"}
      />
    </div>
  );
}