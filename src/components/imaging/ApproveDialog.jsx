import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { decideHeldStudy } from "@/lib/hospital/imaging";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function ApproveDialog({ order, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(decideHeldStudy);
  const [decision, setDecision] = useState("approved");
  const [note, setNote] = useState("");
  const [premedicationNote, setPremedicationNote] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          orderId: order.id,
          decision,
          note,
          premedicationNote: premedicationNote || undefined,
        },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success(
        result.blocks?.length ? "Decision recorded; the study is still blocked" : "Decision recorded",
      );
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Radiologist decision — {order?.procedure_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {order?.patient_name} · {order?.mrn}
            {order?.pregnancy_status && order.pregnancy_status !== "not_applicable"
              ? ` · pregnancy: ${order.pregnancy_status.replace(/_/g, " ")}`
              : ""}
            {order?.contrast ? " · with contrast" : ""}
          </p>
          <Field label="Decision">
            <SelectField className={inputClass} value={decision} onChange={(e) => setDecision(e.target.value)}>
              <option value="approved">Approve — the study may proceed</option>
              <option value="declined">Decline — do not perform</option>
            </SelectField>
          </Field>
          <Field label="Clinical reason" hint="Recorded on the order and in the audit trail.">
            <textarea className={inputClass} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} />
          </Field>
          {order?.contrast && (
            <Field label="Premedication given" hint="Required for a contrast study in an allergic patient.">
              <input className={inputClass} value={premedicationNote} onChange={(e) => setPremedicationNote(e.target.value)} maxLength={300} />
            </Field>
          )}
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={note.trim().length < 3 || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Record decision"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}