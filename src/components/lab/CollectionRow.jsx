import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { sectionLabel } from "@/lib/hospital/labReference";
import { waitLabel } from "@/lib/hospital/format";

const PRIORITY_TONE = { urgent: "warning", stat: "danger" };

export default function CollectionRow({ order, onCollect }) {
  const rejected = order.status === "rejected";

  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {order.patient_name}
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              {order.mrn} · {order.age ?? "—"} yrs · {order.sex || "—"}
            </span>
            {order.priority !== "routine" && (
              <StatusPill tone={PRIORITY_TONE[order.priority] || "warning"}>
                {order.priority}
              </StatusPill>
            )}
            {order.payment_status === "unpaid" && <StatusPill tone="danger">unpaid</StatusPill>}
            {rejected && <StatusPill tone="danger">rejected</StatusPill>}
          </p>
          <p className="mt-0.5 text-[12px] text-foreground">{order.test_name}</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {order.test_code} · {sectionLabel(order.section)} · {order.container || order.specimen}
          </p>
          {rejected && order.rejection_reason && (
            <p className="mt-1 text-[11px] text-[hsl(var(--critical))]">
              Rejected: {order.rejection_reason} — recollect
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {order.tat_overdue ? (
            <StatusPill tone="danger">overdue {waitLabel(order.tat_due_at)}</StatusPill>
          ) : (
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              within TAT
            </span>
          )}
          {onCollect && (
            <Button size="sm" onClick={() => onCollect(order)}>
              {rejected ? "Recollect" : "Collect"}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}