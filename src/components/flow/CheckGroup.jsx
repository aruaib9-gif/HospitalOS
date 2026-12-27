// A set of tick boxes bound to an array of keys.
export default function CheckGroup({ legend, hint, options, value, onChange }) {
  const toggle = (key) => onChange(value.includes(key) ? value.filter((v) => v !== key) : [...value, key]);
  return (
    <fieldset>
      <legend className="text-[13px] font-medium">{legend}</legend>
      {hint && <p className="text-[12px] text-muted-foreground">{hint}</p>}
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={value.includes(o.id)} onChange={() => toggle(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
