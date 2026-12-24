import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { deleteHoliday, saveHoliday, seedHolidayYear } from "@/lib/hospital/workforceSettings";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function HolidayPanel({ holidays = [], today }) {
  const queryClient = useQueryClient();
  const add = useAction(saveHoliday);
  const remove = useAction(deleteHoliday);
  const seed = useAction(seedHolidayYear);
  const [form, setForm] = useState({ date: "", name: "" });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });

  const addMutation = useMutation({
    mutationFn: () => add({ data: { date: form.date, name: form.name } }),
    onSuccess: () => {
      refresh();
      toast.success("Holiday added");
      setForm({ date: "", name: "" });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (id) => remove({ data: { id } }),
    onSuccess: () => {
      refresh();
      toast.success("Holiday removed");
    },
  });

  const seedMutation = useMutation({
    mutationFn: () => seed({ data: { year: Number((today || "2026").slice(0, 4)) } }),
    onSuccess: (result) => {
      refresh();
      toast.success(`${result.added} fixed holiday(s) added`);
    },
  });

  return (
    <div className="space-y-3 p-4">
      <div className="grid gap-2 sm:grid-cols-[150px_1fr_auto] sm:items-end">
        <Field label="Date">
          <input type="date" className={inputClass} value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} />
        </Field>
        <Field label="Holiday">
          <input className={inputClass} value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} maxLength={80} placeholder="Eid al-Fitr (subject to moon sighting)" />
        </Field>
        <Button onClick={() => addMutation.mutate()} disabled={addMutation.isPending || !form.date || form.name.trim().length < 2}>
          Add
        </Button>
      </div>

      <ErrorNote error={addMutation.error || removeMutation.error || seedMutation.error} />

      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => seedMutation.mutate()} disabled={seedMutation.isPending}>
          Add fixed national holidays for {String(today || "").slice(0, 4)}
        </Button>
        <span className="text-[11px] text-muted-foreground">Moveable dates are added by hand each year.</span>
      </div>

      <ul className="max-h-[320px] divide-y divide-border overflow-auto rounded-lg border border-border">
        {holidays.length === 0 && <li className="px-3 py-3 text-[12px] text-muted-foreground">No public holidays recorded.</li>}
        {holidays.map((h) => (
          <li key={h.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="font-mono text-[11px]">{h.date}</span>
            <span className="text-[12px]">{h.name}</span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => removeMutation.mutate(h.id)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}