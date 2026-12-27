import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import SelectField from "@/components/ui/select-field";

// Asks for a reason, and optionally one choice, before an audited action.
export default function ReasonDialog({ title, description, confirm, choices, choiceLabel, defaultChoice, action, onSubmit, onClose }) {
  const [reason, setReason] = useState("");
  const [choice, setChoice] = useState(defaultChoice || choices?.[0]?.id || "");
  const submit = (event) => {
    event.preventDefault();
    onSubmit({ reason: reason.trim(), choice });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {choices && (
            <Field label={choiceLabel}>
              <SelectField className={inputClass} value={choice} onChange={(e) => setChoice(e.target.value)}>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          )}
          <Field label="Reason" hint="At least 5 characters. Kept in the audit trail.">
            <input className={inputClass} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
          </Field>
          <ErrorNote error={action.error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={action.isPending || reason.trim().length < 5 || (choices && !choice)}>
              {confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
