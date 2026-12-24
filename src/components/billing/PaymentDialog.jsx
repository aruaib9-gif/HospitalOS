import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { recordPayment } from "@/lib/hospital/billing";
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
import SelectField from "@/components/ui/select-field";

export default function PaymentDialog({ invoice, depositKobo = 0, trigger }) {
  const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    amount: (balance / 100).toFixed(2),
    funding: "cash",
    reference: "",
    note: "",
  });
  const queryClient = useQueryClient();
  const pay = useAction(recordPayment);

  const mutation = useMutation({
    mutationFn: (payload) => pay({ data: payload }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "account"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "cashier"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      toast.success(`Receipt ${result.payment.receipt_number} issued`);
      setOpen(false);
    },
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = (event) => {
    event.preventDefault();
    const naira = Number(form.amount);
    if (!Number.isFinite(naira) || naira <= 0) return toast.error("Enter an amount greater than zero.");
    const amount = Math.round(naira * 100);
    if (amount > balance) return toast.error("That is more than the outstanding balance.");
    if (form.funding === "deposit" && amount > depositKobo) {
      return toast.error("That is more than is held on the patient's account.");
    }
    mutation.mutate({
      invoiceId: invoice.id,
      amountKobo: amount,
      funding: form.funding,
      reference: form.reference,
      note: form.note,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Record a payment
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            {invoice.invoice_number} · balance {formatMoney(balance)}
            {depositKobo > 0 && <> · {formatMoney(depositKobo)} held on account</>}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount (NGN)">
              <input
                required
                autoFocus
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                className={inputClass}
                value={form.amount}
                onChange={set("amount")}
              />
            </Field>
            <Field label="Received as">
              <SelectField className={inputClass} value={form.funding} onChange={set("funding")}>
                <option value="cash">Cash</option>
                <option value="pos">POS / card</option>
                <option value="transfer">Bank transfer</option>
                <option value="hmo">HMO authorisation</option>
                {depositKobo > 0 && <option value="deposit">Deposit on account</option>}
              </SelectField>
            </Field>
          </div>
          <Field label="Reference" hint="Teller, POS terminal or HMO authorisation code.">
            <input className={inputClass} value={form.reference} onChange={set("reference")} />
          </Field>
          <Field label="Note">
            <input className={inputClass} value={form.note} onChange={set("note")} />
          </Field>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Recording…" : "Record payment"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}