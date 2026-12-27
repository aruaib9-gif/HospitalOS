import { useState } from "react";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { CERTIFICATES, DOCUMENT_KINDS } from "@/lib/portal/documentCore";
import { savePatientDocument } from "@/lib/portal/documentDesk";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

export default function DocumentForm({ encounterId, document, onClose }) {
  const [form, setForm] = useState({ kind: document?.kind || "discharge_summary", body: document?.body || "", valid_from: document?.valid_from || "", valid_to: document?.valid_to || "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const save = usePortalAction(savePatientDocument, onClose);
  const certificate = CERTIFICATES.includes(form.kind);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ encounterId, documentId: document?.id, ...form, ...(certificate ? {} : { valid_from: "", valid_to: "" }) });
      }}
    >
      <Field label="Type">
        <SelectField className={inputClass} value={form.kind} onChange={set("kind")}>
          {Object.entries(DOCUMENT_KINDS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </SelectField>
      </Field>
      {certificate && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="From">
            <input type="date" className={inputClass} value={form.valid_from} onChange={set("valid_from")} />
          </Field>
          <Field label="Until">
            <input type="date" required className={inputClass} value={form.valid_to} onChange={set("valid_to")} />
          </Field>
        </div>
      )}
      <Field label="Text" hint={certificate ? "An employer reads this on paper. Leave out the diagnosis unless the patient agrees." : ""}>
        <textarea required minLength={10} maxLength={12000} rows={8} className={inputClass} value={form.body} onChange={set("body")} />
      </Field>
      <ErrorNote error={save.error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          Save draft
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  );
}
