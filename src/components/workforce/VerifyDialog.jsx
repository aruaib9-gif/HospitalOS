import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { verifyCredential } from "@/lib/hospital/credentials";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function VerifyDialog({ subjectType, subjectId, label, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(verifyCredential);
  const [form, setForm] = useState({
    method: "regulator_portal",
    outcome: "verified",
    note: "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          subjectType,
          subjectId,
          method: form.method,
          outcome: form.outcome,
          note: form.note || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Verification recorded in the audit trail");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Verify {label}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Checked against">
            <SelectField className={inputClass} value={form.method} onChange={(e) => set("method", e.target.value)}>
              <option value="regulator_portal">Regulator portal</option>
              <option value="sighted_original">Sighted the original</option>
              <option value="employer_letter">Employer letter</option>
            </SelectField>
          </Field>
          <Field label="Outcome">
            <SelectField className={inputClass} value={form.outcome} onChange={(e) => set("outcome", e.target.value)}>
              <option value="verified">Verified</option>
              <option value="rejected">Could not verify</option>
              <option value="revoked">Revoked by the regulator</option>
            </SelectField>
          </Field>
          <Field label="Note" hint="What you saw — the number, the register entry, who you spoke to.">
            <textarea className={inputClass} rows={3} value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={400} />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? "Recording…" : "Record verification"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}