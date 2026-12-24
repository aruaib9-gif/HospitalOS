import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { AlertCircle, Search } from "lucide-react";
import { toast } from "sonner";
import { addDiagnosis, searchDiagnosis } from "@/lib/hospital/clinical-record";
import { inputClass } from "@/components/ui-kit/Field";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

export default function DiagnosisSearch({ encounterId, disabled }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("provisional");
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const search = useAction(searchDiagnosis);
  const add = useAction(addDiagnosis);

  const results = useQuery({
    queryKey: ["hos", "icd10", query],
    queryFn: () => search({ data: { query } }),
    enabled: open && query.trim().length >= 2,
  });

  const mutation = useMutation({
    mutationFn: (payload) => add({ data: { encounterId, type, ...payload } }),
    onSuccess: (_, payload) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
      queryClient.invalidateQueries({ queryKey: ["hos", "timeline"] });
      setQuery("");
      setOpen(false);
      toast.success(payload.code ? `Recorded ${payload.code}` : "Uncoded diagnosis recorded");
    },
  });

  const matches = results.data || [];

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            strokeWidth={2}
          />
          <input
            className={`${inputClass} pl-8`}
            value={query}
            disabled={disabled}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder="Diagnosis or ICD-10 code — e.g. malaria"
            aria-label="Search ICD-10"
          />
        </div>
        <SelectField
          value={type}
          onChange={(event) => setType(event.target.value)}
          disabled={disabled}
          className="h-[34px] rounded-lg border border-input bg-card px-2 text-[11.5px]"
          aria-label="Diagnosis type"
        >
          <option value="provisional">Provisional</option>
          <option value="differential">Differential</option>
          <option value="final">Final</option>
        </SelectField>
      </div>

      {open && query.trim().length >= 2 && (
        <div className="mt-1.5 overflow-hidden rounded-lg border border-border bg-card">
          {results.isLoading ? (
            <p className="px-3 py-2 text-[11.5px] text-muted-foreground">Searching…</p>
          ) : matches.length === 0 ? (
            <div className="px-3 py-2">
              <p className="text-[11.5px] text-muted-foreground">
                No ICD-10 match. You can still record it as free text.
              </p>
              <Button
                size="sm"
                className="mt-1.5"
                onClick={() => mutation.mutate({ display: query.trim() })}
                disabled={mutation.isPending}
              >
                Record “{query.trim()}” uncoded
              </Button>
            </div>
          ) : (
            <ul className="max-h-[240px] divide-y divide-border overflow-y-auto">
              {matches.map((entry) => (
                <li key={entry.code}>
                  <button
                    type="button"
                    onClick={() => mutation.mutate({ code: entry.code })}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted"
                  >
                    <span className="w-[58px] shrink-0 font-mono text-[10.5px] text-primary">
                      {entry.code}
                    </span>
                    <span className="text-[11.5px] leading-snug">{entry.display}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="mt-1.5 flex items-start gap-1 text-[10.5px] leading-relaxed text-muted-foreground">
        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} />
        ICD-10 matches come from a curated subset in this prototype. Free-text diagnoses are
        recorded and flagged uncoded for HIM review.
      </p>

      <div className="mt-2">
        <ErrorNote error={mutation.error} />
      </div>
    </div>
  );
}