import { useState } from "react";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";

export default function IncidentForm({ complaint, busy, onSave }) {
  const [incident, setIncident] = useState(!!complaint.incident);
  const [reference, setReference] = useState(complaint.incident_reference || "");
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ step: "incident", incident, reference });
      }}
    >
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={incident} onChange={(event) => setIncident(event.target.checked)} />
        A patient was harmed or could have been
      </label>
      {incident && (
        <Field label="Incident reference" hint="From your incident report. Add it when you have it.">
          <input className={inputClass} maxLength={60} value={reference} onChange={(event) => setReference(event.target.value)} />
        </Field>
      )}
      <Button type="submit" variant="outline" size="sm" disabled={busy}>
        Save
      </Button>
    </form>
  );
}
