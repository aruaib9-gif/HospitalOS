import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Link2 } from "lucide-react";
import { cancelPaymentLink, createPaymentLink } from "@/lib/hospital/cashier";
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

export default function PaymentLinkDialog({ invoice, trigger }) {
  const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState((balance / 100).toFixed(2));
  const [link, setLink] = useState(null);
  const queryClient = useQueryClient();
  const create = useAction(createPaymentLink);
  const cancel = useAction(cancelPaymentLink);

  const mutation = useMutation({
    mutationFn: (payload) => create({ data: payload }),
    onSuccess: (result) => {
      setLink(result);
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      toast.success(`Link ${result.reference} created`);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancel({ data: { linkId: link.id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      toast.success("Payment link cancelled");
      setLink(null);
      setOpen(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setLink(null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Payment link
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            {invoice.invoice_number} · balance {formatMoney(balance)}. The invoice is marked paid
            only when the gateway's signed webhook confirms the payment, once.
          </DialogDescription>
        </DialogHeader>

        {link ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-muted/40 p-4">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Reference to give the patient
              </p>
              <p className="mt-1 font-mono text-[15px] font-medium tracking-wide">
                {link.reference}
              </p>
              <p className="mt-2 text-[11.5px] text-muted-foreground">
                {formatMoney(link.amount_kobo)} · awaiting the gateway's confirmation
              </p>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Only the signed webhook settles this invoice. If it never confirms, cancel the link and
              take the money at the desk instead.
            </p>
            <ErrorNote error={cancelMutation.error} />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => cancelMutation.mutate()}
                disabled={cancelMutation.isPending}
              >
                Cancel link
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const naira = Number(amount);
              if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount.");
              if (naira * 100 > balance) return toast.error("A link cannot ask for more than the balance.");
              mutation.mutate({ invoiceId: invoice.id, amountKobo: Math.round(naira * 100) });
            }}
          >
            <Field label="Amount (NGN)">
              <input
                required
                autoFocus
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                className={inputClass}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
            <ErrorNote error={mutation.error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                <Link2 className="h-3.5 w-3.5" strokeWidth={2} />
                {mutation.isPending ? "Creating…" : "Create link"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}