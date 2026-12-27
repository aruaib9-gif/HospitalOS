import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { formatDateTime } from "@/lib/hospital/format";
import { decideSubmission, openSubmissionFile } from "@/lib/portal/portalReview";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const KIND = { allergy: "New allergy", other_health: "Health news", document: "Document" };
const DONE = { allergy: "Add to allergy list", other_health: "Mark as read", document: "Add to the record" };

export default function SubmissionRow({ item }) {
  const allergy = item.kind === "allergy";
  const [form, setForm] = useState({ substance: item.substance || "", reaction: item.reaction || "", severity: "moderate", verification: "unconfirmed" });
  const [note, setNote] = useState("");
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const decide = usePortalAction(decideSubmission, (result, { accept }) => toast.success(accept ? (allergy ? "Added to the allergy list" : "Done") : "Declined"));
  const openFile = usePortalAction(openSubmissionFile, ({ url }) => window.open(url, "_blank", "noopener"));
  const send = (accept) => decide.mutate({ id: item.id, accept, note, allergy: allergy && accept ? form : undefined });

  return (
    <li className="space-y-3 px-5 py-4 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {KIND[item.kind]}: {item.patient}, {item.mrn}
          </p>
          <p className="text-muted-foreground">
            From {item.by}
            {item.relation !== "self" && ` (${item.relation.replace(/_/g, " ")})`}, {formatDateTime(item.at)}
          </p>
        </div>
        <Link href={`/patients/${item.patient_id}`} className="font-medium text-primary underline">
          Open record
        </Link>
      </div>
      {item.text && <p className="whitespace-pre-wrap">{item.text}</p>}
      {item.kind === "document" && (
        <div className="space-y-2">
          <Button variant="outline" size="sm" disabled={openFile.isPending} onClick={() => openFile.mutate({ id: item.id })}>
            Open file
          </Button>
          <p className="text-muted-foreground">Check the name and date on it belong to this patient. Its type was checked, but it was not scanned for viruses.</p>
          <ErrorNote error={openFile.error} />
        </div>
      )}
      {allergy && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Substance">
            <input className={inputClass} maxLength={120} value={form.substance} onChange={set("substance")} />
          </Field>
          <Field label="Reaction">
            <input className={inputClass} maxLength={200} value={form.reaction} onChange={set("reaction")} />
          </Field>
          <Field label="Severity">
            <SelectField className={inputClass} value={form.severity} onChange={set("severity")}>
              <option value="mild">Mild</option>
              <option value="moderate">Moderate</option>
              <option value="severe">Severe</option>
              <option value="life_threatening">Life-threatening</option>
            </SelectField>
          </Field>
          <Field label="Certainty">
            <SelectField className={inputClass} value={form.verification} onChange={set("verification")}>
              <option value="unconfirmed">Reported by the patient</option>
              <option value="confirmed">Confirmed</option>
            </SelectField>
          </Field>
        </div>
      )}
      <Field label="Note" hint="Needed if you decline">
        <input className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorNote error={decide.error} />
      <div className="flex gap-2">
        <Button disabled={decide.isPending || (allergy && form.substance.trim().length < 2)} onClick={() => send(true)}>
          {DONE[item.kind]}
        </Button>
        <Button variant="outline" disabled={decide.isPending || note.trim().length < 5} onClick={() => send(false)}>
          Decline
        </Button>
      </div>
    </li>
  );
}
