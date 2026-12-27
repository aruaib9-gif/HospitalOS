import { useState } from "react";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";

// One explanation the patient reads, and the decision it goes with.
// `choices`: [step, label, variant].
export default function ReasonForm({ label, choices, busy, onSend }) {
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-3">
      <Field label={label} hint="The patient reads this exactly as you write it.">
        <textarea maxLength={2000} rows={4} className={inputClass} value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {choices.map(([step, name, variant]) => (
          <Button key={step} variant={variant} disabled={busy || reason.trim().length < 10} onClick={() => onSend({ step, reason })}>
            {name}
          </Button>
        ))}
      </div>
    </div>
  );
}
