import { useState } from "react";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { OUTCOMES } from "@/lib/portal/serviceCore";
import SelectField from "@/components/ui/select-field";

export default function ComplaintAnswer({ busy, onSend }) {
  const [form, setForm] = useState({ response: "", outcome: "", learning: "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSend({ step: "respond", ...form });
      }}
    >
      <Field label="Answer to the patient" hint="They read this exactly as you write it.">
        <textarea required minLength={10} maxLength={4000} rows={6} className={inputClass} value={form.response} onChange={set("response")} />
      </Field>
      <Field label="Outcome" hint="For the register. The patient does not see it.">
        <SelectField required className={inputClass} value={form.outcome} onChange={set("outcome")}>
          <option value="">Choose one</option>
          {Object.entries(OUTCOMES).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </SelectField>
      </Field>
      <Field label="What will change (staff only)">
        <textarea maxLength={2000} rows={3} className={inputClass} value={form.learning} onChange={set("learning")} />
      </Field>
      <Button type="submit" disabled={busy}>
        Send answer
      </Button>
    </form>
  );
}
