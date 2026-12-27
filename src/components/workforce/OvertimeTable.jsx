import { Download } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";

const HEADERS = [
  "Staff",
  "Role",
  "Department",
  "Shifts",
  "Rostered hours",
  "Actual hours",
  "Overtime",
  "Nights",
  "Weekends",
  "Public holidays",
  "Late clock-ins",
];

function toCsv(rows) {
  const lines = [HEADERS.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.staff_name,
        r.staff_role,
        r.unit_name,
        r.shifts,
        r.rostered_hours,
        r.actual_hours,
        r.overtime_hours,
        r.nights,
        r.weekends,
        r.holidays,
        r.late_count,
      ]
        .map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`)
        .join(","),
    );
  }
  return lines.join("\n");
}

export default function OvertimeTable({ report, from, to }) {
  if (!report) return null;
  if (!report.rows.length) {
    return <Empty title="Nothing to report for these dates" hint="Attendance and overtime come from published shifts and clock records." />;
  }

  function download() {
    const blob = new Blob([toCsv(report.rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `overtime-${from}_${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Staff" value={report.totals.staff} />
          <Metric label="Rostered h" value={report.totals.rostered} />
          <Metric label="Actual h" value={report.totals.actual} />
          <Metric label="Overtime h" value={report.totals.overtime} />
        </div>
        <Button variant="outline" className="ml-auto" onClick={download}>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-border">
              {["Staff", "Shifts", "Rostered", "Actual", "Overtime", "Nights", "Weekends", "Holidays", "Late"].map((h) => (
                <th key={h} className="px-3 py-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.staff_id} className="border-b border-border/60 last:border-0">
                <td className="px-3 py-2">
                  <p className="text-[12px] font-medium">{row.staff_name}</p>
                  <p className="text-[10.5px] text-muted-foreground">{row.unit_name}</p>
                </td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.shifts}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.rostered_hours}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.actual_hours}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.overtime_hours || "—"}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.nights || "—"}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.weekends || "—"}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.holidays || "—"}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.late_count || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Payroll export only: this module reports the hours, nights, weekends and public holidays; it does not calculate pay.
      </p>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className="font-heading text-[15px] font-semibold tnum">{value}</p>
    </div>
  );
}