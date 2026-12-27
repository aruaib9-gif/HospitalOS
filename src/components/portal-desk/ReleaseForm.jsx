import { useState } from "react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { releaseToPatient } from "@/lib/portal/releaseDesk";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function ReleaseForm({ item }) {
  const [note, setNote] = useState("");
  const [summary, setSummary] = useState("");
  const release = usePortalAction(releaseToPatient, () => toast.success("The patient can now see this result"));
  const send = (how) => release.mutate({ id: item.id, version: item.version, how, note, summary });
  return (
    <div className="space-y-3">
      {item.source === "imaging" && (
        <Field label="Plain-English summary (optional)">
          <textarea rows={3} maxLength={1500} className={inputClass} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
      )}
      <Field label="Note to the patient (optional)">
        <textarea rows={2} maxLength={1000} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorNote error={release.error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={release.isPending} onClick={() => send("clinician")}>
          Release to patient
        </Button>
        <Button variant="outline" disabled={release.isPending} onClick={() => send("discussed")}>
          I have discussed it, show it
        </Button>
      </div>
    </div>
  );
}
