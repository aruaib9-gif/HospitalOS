import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { saveCover } from "@/lib/hospital/packages";

export default function CoverForm({ patientId, cover }) {
  const [form, setForm] = useState({ planName: cover?.plan_name || "", from: cover?.valid_from || "", to: cover?.valid_to || "", naira: cover?.limit_shared ? String(cover.remaining_kobo / 100) : "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const queryClient = useQueryClient();
  const fn = useAction(saveCover);
  const save = useMutation({
    mutationFn: () => fn({ data: { patientId, planName: form.planName, from: form.from, to: form.to, remainingKobo: form.naira === "" ? null : Math.round(Number(form.naira) * 100) } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "packages"] });
      toast.success("Cover details saved");
    },
  });
  return (
    <Panel title="HMO or employer plan" meta="shown to the patient">
      <form
        className="space-y-3 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Plan name">
            <input maxLength={80} className={inputClass} value={form.planName} onChange={set("planName")} />
          </Field>
          <Field label="Cover left (NGN)" hint="Only if the payer told you. Leave empty if not.">
            <input type="number" min="0" step="0.01" className={inputClass} value={form.naira} onChange={set("naira")} />
          </Field>
          <Field label="Active from">
            <input type="date" className={inputClass} value={form.from} onChange={set("from")} />
          </Field>
          <Field label="Active until">
            <input type="date" className={inputClass} value={form.to} onChange={set("to")} />
          </Field>
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" disabled={save.isPending}>
          Save plan
        </Button>
      </form>
    </Panel>
  );
}
