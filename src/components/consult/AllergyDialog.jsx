import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { confirmNoAllergies, recordAllergy } from "@/lib/hospital/clinical-record";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function AllergyDialog({ patientId, encounterId, trigger }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    substance: "",
    reaction: "",
    severity: "moderate",
    verification: "confirmed",
    note: "",
  });
  const queryClient = useQueryClient();
  const record = useAction(recordAllergy);
  const nka = useAction(confirmNoAllergies);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
    queryClient.invalidateQueries({ queryKey: ["hos", "patient", patientId] });
  };

  const recordMutation = useMutation({
    mutationFn: () => record({ data: { patientId, ...form } }),
    onSuccess: () => {
      invalidate();
      setOpen(false);
      setForm({ substance: "", reaction: "", severity: "moderate", verification: "confirmed", note: "" });
      toast.success("Allergy recorded");
    },
  });

  const nkaMutation = useMutation({
    mutationFn: () => nka({ data: { patientId } }),
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast.success("Recorded: no known allergies");
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-[17px] tracking-[-0.02em]">
            Allergy status
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
            Record a reaction, or confirm the patient has none. A note that carries a prescription
            cannot be signed while this is blank.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Field label="Substance">
            <input
              className={inputClass}
              value={form.substance}
              onChange={(event) => setForm((p) => ({ ...p, substance: event.target.value }))}
              placeholder="e.g. Penicillin, sulfonamides, shellfish"
            />
          </Field>
          <Field label="Reaction">
            <input
              className={inputClass}
              value={form.reaction}
              onChange={(event) => setForm((p) => ({ ...p, reaction: event.target.value }))}
              placeholder="e.g. rash, angio-oedema, anaphylaxis"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Severity">
              <SelectField
                className={inputClass}
                value={form.severity}
                onChange={(event) => setForm((p) => ({ ...p, severity: event.target.value }))}
              >
                <option value="mild">Mild</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
                <option value="life_threatening">Life threatening</option>
              </SelectField>
            </Field>
            <Field label="Verification">
              <SelectField
                className={inputClass}
                value={form.verification}
                onChange={(event) => setForm((p) => ({ ...p, verification: event.target.value }))}
              >
                <option value="confirmed">Confirmed</option>
                <option value="unconfirmed">Unconfirmed (patient reports)</option>
              </SelectField>
            </Field>
          </div>
          <Field label="Note">
            <input
              className={inputClass}
              value={form.note}
              onChange={(event) => setForm((p) => ({ ...p, note: event.target.value }))}
              placeholder="Where the information came from"
            />
          </Field>

          <ErrorNote error={recordMutation.error || nkaMutation.error} />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Button
              variant="outline"
              onClick={() => nkaMutation.mutate()}
              disabled={nkaMutation.isPending}
            >
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
              {nkaMutation.isPending ? "Recording…" : "No known allergies"}
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => recordMutation.mutate()}
                disabled={form.substance.trim().length < 2 || recordMutation.isPending}
              >
                {recordMutation.isPending ? "Saving…" : "Record allergy"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}