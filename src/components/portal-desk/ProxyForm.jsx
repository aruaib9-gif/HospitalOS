import { useState } from "react";
import { uploadPrivateFile } from "@/lib/files";
import CodeCard from "@/components/portal/CodeCard";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { PROXY_TYPES, SCOPES, birthdayAt } from "@/lib/portal/portalCore";
import { addProxy } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const CHECKS = {
  parent: "I checked this person's ID and their relationship to the child.",
  caregiver: "The patient told me in person that they agree.",
  legal_authority: "I saw the original document and this person's ID.",
};
const inOneYear = () => new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

export default function ProxyForm({ patient, desk, onDone }) {
  const child = desk.age < 18;
  const types = Object.keys(PROXY_TYPES).filter((t) => (t === "parent" ? child : t === "caregiver" ? desk.age >= 16 : desk.canManage));
  const start = child ? "parent" : "caregiver";
  const endFor = (type) => (type === "parent" ? birthdayAt(patient.birth_date, 18) : inOneYear());
  const [form, setForm] = useState({ name: "", type: start, scope: child ? "full" : "appointments", validTo: endFor(start), basis: "", checked: false });
  const [file, setFile] = useState(null);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const [uploadError, setUploadError] = useState(null);
  const add = usePortalAction(addProxy);

  async function submit(event) {
    event.preventDefault();
    setUploadError(null);
    try {
      const documentUri = file && form.type === "legal_authority" ? (await uploadPrivateFile(file)).file_uri : undefined;
      add.mutate({ ...form, patientId: patient.id, basis: form.basis || undefined, documentUri });
    } catch (error) {
      setUploadError(error);
    }
  }

  if (add.data) {
    return (
      <div className="space-y-3">
        <CodeCard result={add.data} note="For the carer. They use their own account and the patient's date of birth." />
        <Button variant="outline" onClick={onDone}>
          Done
        </Button>
      </div>
    );
  }
  return (
    <form className="space-y-3" onSubmit={submit}>
      <Field label="Carer's full name">
        <input className={inputClass} required minLength={2} maxLength={80} value={form.name} onChange={set("name")} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Who are they?">
          <SelectField className={inputClass} value={form.type} onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value, validTo: endFor(e.target.value), checked: false }))}>
            {types.map((key) => (
              <option key={key} value={key}>
                {PROXY_TYPES[key]}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="They can see">
          <SelectField className={inputClass} value={form.scope} onChange={set("scope")}>
            {Object.entries(SCOPES).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Until">
          <input type="date" className={inputClass} required value={form.validTo} onChange={set("validTo")} />
        </Field>
      </div>
      {form.type === "legal_authority" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Legal document" hint="For example, power of attorney or court order">
            <input className={inputClass} required maxLength={200} value={form.basis} onChange={set("basis")} />
          </Field>
          <Field label="Copy" hint="PDF or photo (stored privately)">
            <input type="file" required accept="application/pdf,image/*" className={inputClass} onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </Field>
        </div>
      )}
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" required className="mt-0.5" checked={form.checked} onChange={(e) => setForm((prev) => ({ ...prev, checked: e.target.checked }))} />
        {CHECKS[form.type]}
      </label>
      <ErrorNote error={uploadError || add.error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={add.isPending}>
          Create carer's code
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
