import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { decidePreauth } from "@/lib/hospital/imaging";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function PreauthDialog({ order, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(decidePreauth);
  const [decision, setDecision] = useState("approved");
  const [reference, setReference] = useState(order?.preauth_reference || "");
  const [note, setNote] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          orderId: order.id,
          decision,
          reference: reference || undefined,
          note: note || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success(decision === "approved" ? "Pre-authorisation approved" : "Declined and requester notified");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pre-authorisation — {order?.procedure_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {order?.hmo_name || "HMO"} · {order?.patient_name} · {order?.urgency}
          </p>
          <Field label="Decision">
            <SelectField className={inputClass} value={decision} onChange={(e) => setDecision(e.target.value)}>
              <option value="approved">Approved — record the authorisation</option>
              <option value="declined">Declined</option>
            </SelectField>
          </Field>
          <Field label="Authorisation reference" hint="From the HMO or the UHAMP portal.">
            <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
          </Field>
          <Field label="Note">
            <textarea className={inputClass} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Record decision"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}