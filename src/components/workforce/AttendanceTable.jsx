import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { recordAttendance } from "@/lib/hospital/attendance";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import Empty from "@/components/ui-kit/Empty";

const TONE = { present: "success", late: "warning", no_show: "danger", due: "info", scheduled: "neutral" };

export default function AttendanceTable({ rows = [] }) {
  const queryClient = useQueryClient();
  const record = useAction(recordAttendance);
  const mutation = useMutation({
    mutationFn: (payload) => record({ data: payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Attendance updated");
    },
  });

  if (!rows.length) {
    return <Empty title="No published shifts on this date" hint="Attendance is measured against the published roster." />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <thead>
          <tr className="border-b border-border">
            {["Staff", "Shift", "In", "Out", "Hours", "State", ""].map((h) => (
              <th key={h} className="px-4 py-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-2">
                <p className="text-[12px] font-medium">{row.staff_name}</p>
                <p className="text-[10.5px] text-muted-foreground">{row.unit_name}</p>
              </td>
              <td className="px-4 py-2 font-mono text-[11px]">{row.shift_code} · {row.rostered_hours}h</td>
              <td className="px-4 py-2 font-mono text-[11px]">{row.clock_in_at ? String(row.clock_in_at).slice(11, 16) : "—"}</td>
              <td className="px-4 py-2 font-mono text-[11px]">{row.clock_out_at ? String(row.clock_out_at).slice(11, 16) : "—"}</td>
              <td className="px-4 py-2 font-mono text-[11px]">{row.actual_hours || "—"}</td>
              <td className="px-4 py-2">
                <StatusPill tone={TONE[row.state] || "neutral"}>
                  {row.state.replace(/_/g, " ")}
                  {row.late_minutes ? ` · ${row.late_minutes}m` : ""}
                </StatusPill>
              </td>
              <td className="px-4 py-2 text-right">
                {row.state === "no_show" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => mutation.mutate({ assignmentId: row.id, kind: "absent" })}
                    disabled={mutation.isPending}
                  >
                    Mark no-show
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}