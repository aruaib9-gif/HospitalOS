import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { inputClass } from "@/components/ui-kit/Field";
import { usePatientSearch } from "@/lib/hospital/queries";
import { ageFrom } from "@/lib/hospital/format";

// Demographics-only picker. It never asks for a chart, so a finance or records
// user can find the right patient without a clinical permission.
export default function PatientPicker({
  value,
  onSelect,
  autoFocus = false,
  placeholder = "Search by name, MRN or phone",
}) {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(id);
  }, [term]);

  const { data } = usePatientSearch(query || undefined);
  const rows = (data?.items || []).slice(0, 6);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-foreground">
            {value.given_name} {value.family_name}
          </p>
          <p className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
            {value.mrn} · {ageFrom(value.birth_date) ?? "—"} yrs · {value.sex || "unknown"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelect(null)}
          className="shrink-0 text-[11px] font-medium text-primary underline"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
        />
        <input
          autoFocus={autoFocus}
          className={`${inputClass} pl-9`}
          placeholder={placeholder}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          aria-label="Search patients"
        />
      </div>
      {query && rows.length > 0 && (
        <ul className="mt-1.5 max-h-[210px] overflow-y-auto rounded-lg border border-border bg-card">
          {rows.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onSelect(p)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-muted"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-medium">
                    {p.given_name} {p.family_name}
                  </span>
                  <span className="block font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                    {p.mrn} · {ageFrom(p.birth_date) ?? "—"} yrs · {p.sex || "unknown"}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {(p.payer_type || "self_pay").replace(/_/g, " ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query && rows.length === 0 && (
        <p className="mt-1.5 px-1 text-[11.5px] text-muted-foreground">
          No patient matches “{query}”. Register them first.
        </p>
      )}
    </div>
  );
}