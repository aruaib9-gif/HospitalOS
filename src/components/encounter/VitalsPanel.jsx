import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveVitals } from "@/lib/hospital/encounters";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { formatDateTime } from "@/lib/hospital/format";

const FIELDS = [
  { key: "temperature_c", label: "Temp °C", step: "0.1" },
  { key: "systolic", label: "Systolic" },
  { key: "diastolic", label: "Diastolic" },
  { key: "pulse", label: "Pulse" },
  { key: "respiratory_rate", label: "Resp /min" },
  { key: "spo2", label: "SpO₂ %" },
  { key: "weight_kg", label: "Weight kg", step: "0.1" },
  { key: "height_cm", label: "Height cm", step: "0.1" },
  { key: "pain_score", label: "Pain /10" },
];

export default function VitalsPanel({ encounter, encounterId }) {
  const initial = encounter.vitals || {};
  const [form, setForm] = useState(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, initial[f.key] ?? ""])),
  );
  const queryClient = useQueryClient();
  const save = useAction(saveVitals);

  const mutation = useMutation({
    mutationFn: (vitals) => save({ data: { encounterId, vitals } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter", encounterId] });
      queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
      toast.success("Vitals recorded");
    },
  });

  const submit = (event) => {
    event.preventDefault();
    const vitals = {};
    for (const [key, raw] of Object.entries(form)) {
      if (raw === "" || raw === null) continue;
      const num = Number(raw);
      if (!Number.isNaN(num)) vitals[key] = num;
    }
    mutation.mutate(vitals);
  };

  return (
    <Panel
      title="Vitals"
      meta={
        encounter.vitals_recorded_at
          ? `${encounter.vitals_recorded_by || ""} · ${formatDateTime(encounter.vitals_recorded_at)}`
          : "not recorded"
      }
    >
      <form onSubmit={submit} className="px-5 py-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <input
                type="number"
                step={f.step || "1"}
                className={inputClass}
                value={form[f.key]}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, [f.key]: event.target.value }))
                }
                inputMode="decimal"
              />
            </Field>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            Values are stored against this encounter
          </p>
          <Button type="submit" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save vitals"}
          </Button>
        </div>
        <div className="mt-3">
          <ErrorNote error={mutation.error} />
        </div>
      </form>
    </Panel>
  );
}