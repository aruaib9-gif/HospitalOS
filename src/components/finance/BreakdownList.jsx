import { formatMoney } from "@/lib/hospital/format";

const LABELS = {
  cash: "Cash",
  pos: "POS",
  transfer: "Bank transfer",
  deposit: "Deposit draw-down",
  hmo: "HMO",
  payment_link: "Payment link",
  consultation: "Consultation",
  laboratory: "Laboratory",
  pharmacy: "Pharmacy",
  procedure: "Procedure",
  manual: "Manual",
};

export default function BreakdownList({ rows = [], emptyHint = "Nothing recorded for this day." }) {
  const total = rows.reduce((sum, row) => sum + (Number(row.amount_kobo) || 0), 0);
  const max = rows.reduce((peak, row) => Math.max(peak, Number(row.amount_kobo) || 0), 0);

  if (!rows.length) {
    return <p className="px-5 py-6 text-[12px] text-muted-foreground">{emptyHint}</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => {
        const width = max > 0 ? Math.max(2, Math.round(((Number(row.amount_kobo) || 0) / max) * 100)) : 0;
        const share = total > 0 ? Math.round(((Number(row.amount_kobo) || 0) / total) * 100) : 0;
        return (
          <li key={row.label} className="px-5 py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[12px] font-medium">{LABELS[row.label] || row.label || "Unspecified"}</span>
              <span className="tnum text-[12px]">{formatMoney(row.amount_kobo)}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${width}%` }} />
              </div>
              <span className="w-8 text-right font-mono text-[9.5px] text-muted-foreground">{share}%</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}