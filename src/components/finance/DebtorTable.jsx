import Link from "next/link";
import { formatMoney } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";

const BUCKETS = ["0-30", "31-60", "61-90", "90+"];
const TONE = { open: "warning", part_paid: "info", paid: "success", void: "neutral" };

export default function DebtorTable({ debtors }) {
  const buckets = debtors?.buckets || {};
  const rows = debtors?.rows || [];

  return (
    <div>
      <div className="grid grid-cols-2 divide-x divide-border border-b border-border sm:grid-cols-4">
        {BUCKETS.map((bucket) => (
          <div key={bucket} className="px-4 py-3">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              {bucket} days
            </p>
            <p className="tnum mt-1 text-[13px] font-semibold">{formatMoney(buckets[bucket] || 0)}</p>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="px-5 py-6 text-[12px] text-muted-foreground">No unpaid invoices on the books.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-border text-left font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                <th className="px-4 py-2 font-normal">Invoice</th>
                <th className="px-4 py-2 font-normal">Patient</th>
                <th className="px-4 py-2 font-normal">Payer</th>
                <th className="px-4 py-2 text-right font-normal">Age</th>
                <th className="px-4 py-2 text-right font-normal">Balance</th>
                <th className="px-4 py-2 font-normal">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2">
                    <Link
                      href={`/billing/${row.id}`}
                      className="font-mono text-[11px] text-primary underline-offset-2 hover:underline"
                    >
                      {row.invoice_number}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    {row.patient_name}{" "}
                    <span className="font-mono text-[10px] text-muted-foreground">{row.mrn}</span>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{row.payer_type?.replace("_", " ")}</td>
                  <td className="tnum px-4 py-2 text-right">{row.days} d</td>
                  <td className="tnum px-4 py-2 text-right font-medium">{formatMoney(row.balance_kobo)}</td>
                  <td className="px-4 py-2">
                    <StatusPill tone={TONE[row.status] || "neutral"}>{row.status?.replace("_", " ")}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}