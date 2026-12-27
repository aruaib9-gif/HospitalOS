import { LANGUAGES } from "@/lib/portal/portalText";
import SelectField from "@/components/ui/select-field";

export default function LanguagePicker({ language, onChange }) {
  return (
    <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
      <span>Language</span>
      <SelectField value={language} onChange={(e) => onChange(e.target.value)} className="h-11 rounded-lg border border-input bg-card px-2 text-[15px] text-foreground">
        {Object.entries(LANGUAGES).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </SelectField>
    </label>
  );
}
