import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { decideDiscount } from "@/lib/hospital/finance";
import { formatMoney } from "@/lib/hospital/format";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function DiscountApprovalRow({ invoice, permissions, myName }) {
  const [note, setNote] = useState("");
  const queryClient = useQueryClient();
  const decide = useAction(decideDiscount);

  const mutation = useMutation({
    mutationFn: (approve) => decide({ data: { invoiceId: invoice.id, approve, note } }),
    onSuccess: (_, approve) => {
      toast.success(approve ? "Discount approved" : "Discount rejected");
      setNote("");
      queryClient.invalidateQueries({ queryKey: ["hos", "approvals"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "finance"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
    },
  });

  const self = !!myName && invoice.discount_requested_by_name === myName;

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium">
            {invoice.patient_name}{" "}
            <span className="font-mono text-[10px] text-muted-foreground">{invoice.mrn}</span>
          </p>
          <p className="text-[11.5px] text-muted-foreground">
            {invoice.discount_percent}% off {invoice.invoice_number} · subtotal{" "}
            {formatMoney(invoice.subtotal_kobo)} · {invoice.discount_reason}
          </p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            asked by {invoice.discount_requested_by_name}
          </p>
        </div>
      </div>

      {permissions?.has("discount.approve") && (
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
          <Button size="sm" disabled={self || mutation.isPending} onClick={() => mutation.mutate(true)}>
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={self || mutation.isPending}
            onClick={() => mutation.mutate(false)}
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
            Reject
          </Button>
        </div>
      )}

      <ErrorNote error={mutation.error} />
    </li>
  );
}