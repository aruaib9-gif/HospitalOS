// One set of large radio rows.
export default function Choice({ legend, name, value, options, onChange }) {
  return (
    <fieldset>
      <legend className="text-[18px] font-semibold">{legend}</legend>
      <div className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
            <span>
              <span className="block font-medium">{o.label}</span>
              {o.hint && <span className="block text-[15px] text-muted-foreground">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
