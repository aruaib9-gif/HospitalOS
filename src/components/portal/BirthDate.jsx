import { useState } from "react";

const PARTS = [
  ["day", 2],
  ["month", 2],
  ["year", 4],
];

// Three number boxes: faster than scrolling a calendar back to 1956 on a phone.
export default function BirthDate({ legend, labels, onChange }) {
  const [parts, setParts] = useState({ day: "", month: "", year: "" });
  const update = (key, value) => {
    const next = { ...parts, [key]: value.replace(/\D/g, "") };
    setParts(next);
    const iso = `${next.year}-${next.month.padStart(2, "0")}-${next.day.padStart(2, "0")}`;
    const real = next.year.length === 4 && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso);
    onChange(real ? iso : "");
  };

  return (
    <fieldset>
      <legend className="text-[16px] font-medium">{legend}</legend>
      <div className="mt-2 flex gap-3">
        {PARTS.map(([key, size]) => (
          <label key={key} className="text-[14px] text-muted-foreground">
            {labels[key]}
            <input
              inputMode="numeric"
              autoComplete="off"
              required
              maxLength={size}
              value={parts[key]}
              onChange={(e) => update(key, e.target.value)}
              className={`mt-1 block h-12 rounded-lg border border-input bg-card px-3 text-[18px] text-foreground ${size === 4 ? "w-24" : "w-16"}`}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
