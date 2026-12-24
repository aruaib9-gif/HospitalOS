import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Percent } from "lucide-react";
import { applyDiscount } from "@/lib/hospital/finance";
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

export default function DiscountDialog({ invoice, trigger }) {
  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState("");
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const apply = useAction(applyDiscount);

  const mutation = useMutation({
    mutationFn: (payload) => apply({ data: payload }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "account"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "approvals"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      toast.success(
        result.pending
          ? "Above your limit — sent to a finance manager for approval"
          : "Discount applied",
      );
      setOpen(false);
      setPercent("");
      setReason("");
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Apply a discount
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            {invoice.invoice_number} · subtotal {formatMoney(invoice.subtotal_kobo)}. A discount
            above the facility's cashier limit needs a finance manager.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(percent);
            if (!Number.isFinite(value) || value <= 0 || value > 100) {
              return toast.error("Enter a discount between 0 and 100.");
            }
            if (reason.trim().length < 5) return toast.error("Give a reason for the discount.");
            mutation.mutate({ invoiceId: invoice.id, percent: value, reason });
          }}
        >
          <Field label="Discount (%)">
            <input
              required
              autoFocus
              type="number"
              min="0.01"
              max="100"
              step="0.01"
              inputMode="decimal"
              className={inputClass}
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              placeholder="10"
            />
          </Field>
          <Field label="Reason">
            <input
              required
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. staff family rate"
            />
          </Field>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              <Percent className="h-3.5 w-3.5" strokeWidth={2} />
              {mutation.isPending ? "Applying…" : "Apply discount"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}