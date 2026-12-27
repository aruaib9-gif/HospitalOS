import { useState } from "react";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import SelectField from "@/components/ui/select-field";

// Name, date of birth or sex. The old value stays in the amendment.
export default function DetailsCorrection({ fields, busy, onSave }) {
  const [key, setKey] = useState(fields[0].key);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const field = fields.find((f) => f.key === key);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ step: "correct", field: key, value, reason });
      }}
    >
      <p className="text-[13px]">Check an identity document before you change anything.</p>
      <Field label="What to correct" hint={`The record says: ${field.now || "blank"}`}>
        <SelectField
          className={inputClass}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setValue("");
          }}
        >
          {fields.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </SelectField>
      </Field>
      <Field label="Correct value">
        {key === "sex" ? (
          <SelectField required className={inputClass} value={value} onChange={(event) => setValue(event.target.value)}>
            <option value="">Choose one</option>
            {["female", "male", "other", "unknown"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </SelectField>
        ) : (
          <input type={key === "birth_date" ? "date" : "text"} required={key !== "other_names"} maxLength={120} className={inputClass} value={value} onChange={(event) => setValue(event.target.value)} />
        )}
      </Field>
      <Field label="Reason" hint="The patient sees this. Say which document you checked.">
        <textarea required minLength={10} maxLength={2000} rows={3} className={inputClass} value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
      <Button type="submit" disabled={busy}>
        Correct the record
      </Button>
    </form>
  );
}
