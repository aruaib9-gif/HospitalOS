import { useState } from "react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import CheckGroup from "@/components/flow/CheckGroup";
import { saveFlowRules } from "@/lib/hospital/flowAdmin";
import { DEFAULT_SETTING, PRIORITY_GROUPS } from "@/lib/hospital/flowCore";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import SelectField from "@/components/ui/select-field";

const GROUPS = Object.entries(PRIORITY_GROUPS).map(([id, g]) => ({ id, name: g.label }));
const NUMBERS = [
  ["overdue_minutes", "Minutes over target before moving to the top", 0, 240],
  ["arrival_minutes", "Minutes to arrive after a call", 1, 60],
  ["max_recalls", "Recalls before a no-show", 0, 5],
  ["walking_minutes", "Walking time between rooms (minutes)", 0, 30],
  ["change_minutes", "Tell patients when the estimate rises by (minutes)", 5, 60],
];

export default function RulesForm({ setup }) {
  const [form, setForm] = useState(() => Object.fromEntries(Object.keys(DEFAULT_SETTING).map((k) => [k, setup.rules[k] ?? DEFAULT_SETTING[k]])));
  const save = useFlowAction(saveFlowRules, { onSuccess: () => toast.success("Queue rules saved") });
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Panel title="Queue rules" bodyClassName="p-5">
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form);
        }}
      >
        <Field label="Payment" hint="Red and orange patients are never held for payment.">
          <SelectField className={inputClass} value={form.payment_mode} onChange={(e) => set("payment_mode")(e.target.value)}>
            <option value="before">Pay before tests, imaging and pharmacy</option>
            <option value="after">Pay at any point in the visit</option>
            <option value="none">No payment step</option>
          </SelectField>
        </Field>
        <CheckGroup legend="Priority groups" hint="Moves these patients up within the same urgency. Age is read from the record." options={GROUPS} value={form.groups} onChange={set("groups")} />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.appointment_priority} onChange={(e) => set("appointment_priority")(e.target.checked)} />
          Booked patients who arrive on time go ahead of walk-ins near their slot
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {NUMBERS.map(([key, label, min, max]) => (
            <Field key={key} label={label}>
              <input type="number" required min={min} max={max} className={inputClass} value={form[key]} onChange={(e) => set(key)(e.target.value === "" ? "" : Number(e.target.value))} />
            </Field>
          ))}
        </div>
        {setup.clinics.length > 0 && (
          <CheckGroup legend="Sensitive clinics" hint='Patients see "Specialist consultation" instead of the usual step name.' options={setup.clinics} value={form.sensitive_clinic_ids} onChange={set("sensitive_clinic_ids")} />
        )}
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.sensitive_imaging} onChange={(e) => set("sensitive_imaging")(e.target.checked)} />
          Show every imaging step to patients as "Scan"
        </label>
        <p className="text-[12.5px] text-muted-foreground">Laboratory tests are always shown to patients as "Blood test", never by name.</p>
        <ErrorNote error={save.error} />
        <Button type="submit" disabled={save.isPending}>
          Save rules
        </Button>
      </form>
    </Panel>
  );
}
