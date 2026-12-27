import { cn } from "@/lib/utils";

// A row of filters. `options`: [value, label, count].
export default function Tabs({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([key, name, count]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn("h-9 rounded-lg border px-3 text-[12.5px] font-medium transition-colors", value === key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}
        >
          {name}
          {count > 0 && <span className="tnum ml-1.5">{count}</span>}
        </button>
      ))}
    </div>
  );
}
