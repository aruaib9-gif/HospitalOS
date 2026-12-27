import { useState } from "react";
import { toast } from "sonner";
import TestCategories from "@/components/portal-desk/TestCategories";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { saveReleaseRules } from "@/lib/portal/releaseRules";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const NUMBERS = [
  ["auto_hours", "Hours before a normal result shows", 0, 168],
  ["remind_days", "Days before the clinician is reminded", 1, 60],
  ["escalate_days", "Days before the head is told", 2, 90],
];

export default function ReleaseRulesForm({ setup }) {
  const [form, setForm] = useState({ ...setup.rules, heads: setup.heads, categories: Object.fromEntries(setup.tests.map((t) => [t.key, t.category])) });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = usePortalAction(saveReleaseRules, () => toast.success("Result rules saved"));
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ ...form, categories: Object.entries(form.categories).map(([key, category]) => ({ key, category })) });
      }}
    >
      <Panel title="Timing" bodyClassName="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {NUMBERS.map(([key, label, min, max]) => (
            <Field key={key} label={label}>
              <input type="number" required min={min} max={max} className={inputClass} value={form[key]} onChange={(e) => set(key, e.target.value === "" ? "" : Number(e.target.value))} />
            </Field>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.images} onChange={(e) => set("images", e.target.checked)} />
          Patients may open key images of a released scan, after they confirm it is them
        </label>
      </Panel>
      <Panel title="Head of each clinic" bodyClassName="space-y-3 p-5">
        <p className="text-[13px] text-muted-foreground">Told when a result waits too long. With no name, the medical director is told.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {form.heads.map((head, index) => (
            <Field key={head.department} label={head.department}>
              <SelectField className={inputClass} value={head.user_id} onChange={(e) => set("heads", form.heads.map((h, i) => (i === index ? { ...h, user_id: e.target.value } : h)))}>
                <option value="">Medical director</option>
                {setup.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          ))}
        </div>
      </Panel>
      <TestCategories tests={setup.tests} value={form.categories} onChange={(categories) => set("categories", categories)} />
      <ErrorNote error={save.error} />
      <Button type="submit" disabled={save.isPending}>
        Save result rules
      </Button>
    </form>
  );
}
