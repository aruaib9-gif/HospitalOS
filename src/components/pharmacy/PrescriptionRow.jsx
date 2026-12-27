import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { reviewPrescription } from "@/lib/hospital/prescribing";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import ReasonDialog from "@/components/pharmacy/ReasonDialog";
import DispenseDialog from "@/components/pharmacy/DispenseDialog";
import RepeatReadyButton from "@/components/portal-desk/RepeatReadyButton";
import { formatDateTime } from "@/lib/hospital/format";

const OPEN = ["active", "partially_dispensed", "prescribed"];

const REVIEW_TONE = { pending: "warning", accepted: "success", queried: "primary", rejected: "danger" };

export default function PrescriptionRow({ order, permissions = [], facility }) {
  const [dispensing, setDispensing] = useState(false);
  const [reviewAction, setReviewAction] = useState(null);
  const queryClient = useQueryClient();
  const review = useAction(reviewPrescription);

  const canReview = permissions.includes("rx.review");
  const canPrepare = permissions.includes("rx.prepare");
  const owed = Math.max(0, Number(order.quantity || 0) - Number(order.quantity_dispensed || 0));
  const interruptive = (order.alerts || []).filter((a) => a.tier !== "passive");

  const mutation = useMutation({
    mutationFn: ({ action, note }) => review({ data: { orderId: order.id, action, note } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "pharmacy"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter", order.encounter_id] });
      setReviewAction(null);
      toast.success("Prescription reviewed");
    },
  });

  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-[13px] font-medium text-foreground">{order.drug_name}</p>
            {order.is_controlled && <StatusPill tone="danger">controlled</StatusPill>}
            {order.repeat_of && <StatusPill tone="info">repeat</StatusPill>}
            <StatusPill tone={REVIEW_TONE[order.review_status] || "neutral"}>
              review: {order.review_status}
            </StatusPill>
          </div>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {order.dose} {order.route} {order.frequency} · {order.duration_days} days · qty{" "}
            {order.quantity}
            {order.indication ? ` · ${order.indication}` : ""}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/80">
            {order.patient_name} · {order.mrn} · {order.prescribed_by_name} ·{" "}
            {formatDateTime(order.prescribed_at)}
          </p>
          {(order.allergies || []).length > 0 && (
            <p className="mt-1.5 text-[11.5px] text-[hsl(var(--critical))]">
              Allergy alert: {order.allergies.join(", ")}
            </p>
          )}
          {interruptive.length > 0 && (
            <p className="mt-1.5 text-[11px] text-[hsl(var(--warning))]">
              {interruptive.map((a) => a.title).join(" · ")}
              {order.overrides?.length ? ` — overridden: ${order.overrides[order.overrides.length - 1].reason}` : ""}
            </p>
          )}
          {owed > 0 && order.status !== "draft" && (
            <p className="mt-1.5 text-[11px] text-[hsl(var(--warning))]">
              {owed} unit(s) still owed · {order.available} in stock
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {order.status === "dispensed" && <StatusPill tone="success">dispensed · {order.dispensed_by_name}</StatusPill>}
          {order.status === "completed" && <StatusPill tone="success">completed</StatusPill>}
          {order.status === "partially_dispensed" && <StatusPill tone="primary">part dispensed</StatusPill>}
          {order.status === "rejected" && <StatusPill tone="danger">rejected</StatusPill>}
          {order.status === "stopped" && <StatusPill tone="danger">stopped</StatusPill>}

          {canReview && order.review_status === "pending" && OPEN.includes(order.status) && (
            <>
              <Button size="sm" variant="outline" onClick={() => mutation.mutate({ action: "accept" })}>
                Accept
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setReviewAction("query")}>
                Query
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setReviewAction("reject")}>
                Reject
              </Button>
            </>
          )}
          {canPrepare && order.repeat_of && order.status === "active" && order.review_status === "accepted" && <RepeatReadyButton orderId={order.id} />}
          {canPrepare && OPEN.includes(order.status) && order.review_status !== "queried" && order.review_status !== "rejected" && (
            <Button size="sm" onClick={() => setDispensing(true)}>
              Dispense
            </Button>
          )}
        </div>
      </div>

      <div className="mt-2">
        <ErrorNote error={mutation.error} />
      </div>

      <ReasonDialog
        open={!!reviewAction}
        onOpenChange={(open) => !open && setReviewAction(null)}
        title={reviewAction === "reject" ? "Reject this prescription" : "Query this prescription"}
        description={
          reviewAction === "reject"
            ? "The prescriber is told why. Nothing is dispensed."
            : "The prescription is held until the prescriber responds."
        }
        label="Note to the prescriber"
        confirmLabel={reviewAction === "reject" ? "Reject" : "Send query"}
        tone="danger"
        busy={mutation.isPending}
        error={mutation.error}
        onConfirm={(note) => mutation.mutate({ action: reviewAction, note })}
      />

      <DispenseDialog
        open={dispensing}
        onOpenChange={setDispensing}
        order={order}
        facility={facility}
      />
    </li>
  );
}