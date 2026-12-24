import { useSubscriptionMetrics } from "@/lib/hospital/queries";

const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

function Cell({ label, value, tone }) {
  return (
    <div className="px-4 py-3">
      <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <p className={`mt-1 font-heading text-[17px] font-semibold leading-none tnum ${tone || ""}`}>
        {value}
      </p>
    </div>
  );
}

export default function MetricsStrip() {
  const { data } = useSubscriptionMetrics();
  if (!data) return null;

  return (
    <div className="grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
      <Cell label="MRR" value={money(data.mrr)} />
      <Cell label="ARR" value={money(data.arr)} />
      <Cell label="Paying" value={data.paying} />
      <Cell label="Trialing" value={data.trialing} />
      <Cell
        label="Restricted"
        value={data.restricted}
        tone={data.restricted ? "text-[hsl(var(--critical))]" : ""}
      />
      <Cell label="Churned (30d)" value={data.churned} />
    </div>
  );
}