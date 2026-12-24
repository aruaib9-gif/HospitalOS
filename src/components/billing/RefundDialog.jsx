import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { requestRefund } from "@/lib/hospital/cashier";
import { formatMoney } from "@/lib/hospital/format";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function RefundDialog({ payment, trigger }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const queryClient = useQueryClient();
  const request = useAction(requestRefund);

  const mutation = useMutation({
    mutationFn: (payload) => request({ data: payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "account"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "approvals"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      toast.success("Refund sent to a finance manager for approval");
      setOpen(false);
      setReason("");
      setAmount("");
    },
  });

  const full = (Number(payment.amount_kobo) || 0) / 100;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Request a refund
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            {payment.receipt_number} · {formatMoney(payment.amount_kobo)} by{" "}
            {String(payment.funding || "").replace(/_/g, " ")}. A finance manager must approve it
            before any money leaves the desk.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 5) return toast.error("Give a reason for the refund.");
            const naira = Number(amount || full);
            if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount.");
            if (naira > full) return toast.error("A refund cannot exceed the original payment.");
            mutation.mutate({
              paymentId: payment.id,
              amountKobo: Math.round(naira * 100),
              reason,
            });
          }}
        >
          <Field label="Amount (NGN)" hint={`Full payment is ${formatMoney(payment.amount_kobo)}.`}>
            <input
              inputMode="decimal"
              className={inputClass}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={full.toFixed(2)}
            />
          </Field>
          <Field label="Reason" hint="Shown on the refund record and in the audit trail.">
            <input
              required
              autoFocus
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. duplicate payment at the desk"
            />
          </Field>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={mutation.isPending}>
              <Undo2 className="h-3.5 w-3.5" strokeWidth={2} />
              {mutation.isPending ? "Sending…" : "Request refund"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}