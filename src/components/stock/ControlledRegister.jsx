import { formatDateTime } from "@/lib/hospital/format";

const DIRECTION_TONE = { in: "text-[hsl(var(--success))]", out: "text-[hsl(var(--critical))]", adjustment: "text-[hsl(var(--warning))]" };

export default function ControlledRegister({ entries = [], balances = [] }) {
  return (
    <div>
      {balances.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-border px-5 py-3">
          {balances.map((row) => (
            <span
              key={row.code}
              className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground"
            >
              {row.generic_name}: <span className="text-foreground">{row.balance}</span> on hand
            </span>
          ))}
        </div>
      )}
      {entries.length === 0 ? (
        <p className="px-5 py-4 text-[12px] text-muted-foreground">
          No controlled movements recorded yet.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-foreground">
                  {entry.generic_name}{" "}
                  <span className={`font-mono text-[10px] uppercase ${DIRECTION_TONE[entry.direction] || ""}`}>
                    {entry.direction}
                  </span>
                </p>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {entry.quantity} unit(s) · balance {entry.balance_after} · batch {entry.batch_no || "—"} ·{" "}
                  {entry.actor_name}
                  {entry.witness_name ? ` + ${entry.witness_name}` : ""} ·{" "}
                  {formatDateTime(entry.recorded_at)}
                </p>
              </div>
              {entry.patient_mrn && (
                <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {entry.patient_mrn}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}