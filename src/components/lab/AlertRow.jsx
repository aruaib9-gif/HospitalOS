import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { acknowledgeAlert } from "@/lib/hospital/labAlerts";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

const LEVEL_LABEL = { critical_low: "Critical low", critical_high: "Critical high" };

export default function AlertRow({ alert }) {
  const queryClient = useQueryClient();
  const acknowledge = useAction(acknowledgeAlert);

  const mutation = useMutation({
    mutationFn: () => acknowledge({ data: { alertId: alert.id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      toast.success("Acknowledged");
    },
  });

  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {alert.test_name}
            <span className="font-mono text-[11px] text-[hsl(var(--critical))] tnum">
              {alert.value_text}
            </span>
            <StatusPill tone={alert.status === "acknowledged" ? "success" : "danger"}>
              {alert.status}
            </StatusPill>
            {alert.mine && <StatusPill tone="info">for you</StatusPill>}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            {alert.patient_name} · {alert.mrn} · {LEVEL_LABEL[alert.level] || alert.level}
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            notified {alert.notified_to_name} · {formatDateTime(alert.notified_at)}
            {alert.escalated_at && ` · escalated to ${alert.escalated_to_name}`}
            {alert.acknowledged_at &&
              ` · acknowledged by ${alert.acknowledged_by_name} ${formatDateTime(alert.acknowledged_at)}`}
          </p>
        </div>

        {["open", "escalated"].includes(alert.status) && (
          <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            Acknowledge
          </Button>
        )}
      </div>
      <ErrorNote error={mutation.error} />
    </li>
  );
}