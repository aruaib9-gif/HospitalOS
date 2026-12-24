import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Banknote, Check, X } from "lucide-react";
import { decideRefund, payRefund } from "@/lib/hospital/cashier";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";

const TONE = { requested: "warning", approved: "info", rejected: "danger", paid: "success" };

export default function RefundApprovalRow({ refund, permissions, myName }) {
  const [note, setNote] = useState("");
  const queryClient = useQueryClient();
  const decide = useAction(decideRefund);
  const pay = useAction(payRefund);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "approvals"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
  };

  const decideMutation = useMutation({
    mutationFn: (approve) => decide({ data: { refundId: refund.id, approve, note } }),
    onSuccess: (_, approve) => {
      toast.success(approve ? "Refund approved — pay it at the desk" : "Refund rejected");
      setNote("");
      refresh();
    },
  });

  const payMutation = useMutation({
    mutationFn: () => pay({ data: { refundId: refund.id } }),
    onSuccess: (result) => {
      toast.success(`Refund paid — ${result.payment.receipt_number}`);
      refresh();
    },
  });

  const self = !!myName && refund.requested_by_name === myName;

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium">
            {refund.patient_name}{" "}
            <span className="font-mono text-[10px] text-muted-foreground">{refund.mrn}</span>
          </p>
          <p className="text-[11.5px] text-muted-foreground">
            {formatMoney(refund.amount_kobo)} by {refund.method} · receipt {refund.receipt_number} ·{" "}
            {refund.reason}
          </p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            asked by {refund.requested_by_name} · {formatDateTime(refund.requested_at)}
          </p>
        </div>
        <StatusPill tone={TONE[refund.status] || "neutral"}>{refund.status}</StatusPill>
      </div>

      {refund.status === "requested" && permissions?.has("refund.approve") && (
        <div className="mt-2.5 flex flex-wrap items-end gap-2">
          <Field label="Decision note" className="min-w-[220px] flex-1">
            <input
              className={inputClass}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={self ? "You cannot approve your own request" : "Optional"}
              disabled={self}
            />
          </Field>
          <Button
            size="sm"
            disabled={self || decideMutation.isPending}
            onClick={() => decideMutation.mutate(true)}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={self || decideMutation.isPending}
            onClick={() => decideMutation.mutate(false)}
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
            Reject
          </Button>
        </div>
      )}

      {refund.status === "approved" && permissions?.has("payment.record") && (
        <div className="mt-2.5 flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={payMutation.isPending} onClick={() => payMutation.mutate()}>
            <Banknote className="h-3.5 w-3.5" strokeWidth={2} />
            {payMutation.isPending ? "Paying…" : "Pay out"}
          </Button>
          <span className="text-[11px] text-muted-foreground">
            Approved by {refund.decided_by_name}
          </span>
        </div>
      )}

      <ErrorNote error={decideMutation.error || payMutation.error} />
    </li>
  );
}