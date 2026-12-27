import Field, { inputClass } from "@/components/ui-kit/Field";
import SelectField from "@/components/ui/select-field";

// Picks who is responsible, and saves at once.
export default function PersonSelect({ label, value, name, people, disabled, onChange }) {
  const known = people.some((p) => p.id === value);
  return (
    <Field label={label}>
      <SelectField className={inputClass} value={value} disabled={disabled} onChange={(event) => event.target.value && onChange(event.target.value)}>
        {!known && <option value={value}>{name || "Nobody yet"}</option>}
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
    </Field>
  );
}
