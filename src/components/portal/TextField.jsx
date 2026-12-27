import SelectField from "@/components/ui/select-field";
export const fieldClass = "mt-1 block h-12 w-full rounded-lg border border-input bg-card px-3 text-[16px] text-foreground";

export default function TextField({ label, options, ...props }) {
  return (
    <label className="block text-[15px]">
      {label}
      {options ? (
        <SelectField className={fieldClass} {...props}>
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </SelectField>
      ) : (
        <input maxLength={120} className={fieldClass} {...props} />
      )}
    </label>
  );
}
