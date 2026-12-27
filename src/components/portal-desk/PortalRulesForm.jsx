import { useState } from "react";
import { toast } from "sonner";
import CheckGroup from "@/components/flow/CheckGroup";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { DEFAULT_SETTING } from "@/lib/portal/portalCore";
import { savePortalRules } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";

const NUMBERS = [
  ["invite_hours", "Hours a code works", 1, 168],
  ["reduce_age", "Age a parent's access is reduced", 13, 18],
  ["confidential_age", "Age confidential services are hidden from parents", 10, 18],
  ["hide_hours", "Hours private tests stay hidden after a new sign-in", 0, 168],
];
const KEYS = Object.keys(DEFAULT_SETTING).filter((key) => key !== "confirmed_at");

export default function PortalRulesForm({ setup }) {
  const [form, setForm] = useState(() => Object.fromEntries(KEYS.map((key) => [key, setup.rules[key]])));
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = usePortalAction(savePortalRules, () => toast.success("Portal rules saved"));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(form);
      }}
    >
      <Panel title="Confidential services for young people" bodyClassName="space-y-5 p-5">
        <p className="text-[13px] text-muted-foreground">
          Parents never see these visits, tests or bill items once the child reaches the age below. Patients confirm it is them before seeing these tests.
        </p>
        {!setup.rules.confirmed_at && (
          <p className="rounded-lg bg-[hsl(var(--warning))]/10 px-3 py-2 text-[13px] text-[hsl(var(--warning))]">
            Not confirmed yet. Until you save this page, parents see no visits, tests or appointments for children of that age.
          </p>
        )}
        {setup.clinics.length > 0 ? (
          <CheckGroup legend="Clinics" options={setup.clinics} value={form.confidential_clinic_ids} onChange={set("confidential_clinic_ids")} />
        ) : (
          <p className="text-[13px] text-muted-foreground">No clinics yet. Come back here after you add them.</p>
        )}
        {setup.tests.length > 0 ? (
          <CheckGroup legend="Tests" options={setup.tests} value={form.confidential_tests} onChange={set("confidential_tests")} />
        ) : (
          <p className="text-[13px] text-muted-foreground">HIV screening and pregnancy tests are included. Your other tests appear here once the laboratory catalogue is set up.</p>
        )}
      </Panel>
      <Panel title="Access" bodyClassName="space-y-5 p-5">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.preregistration} onChange={(e) => set("preregistration")(e.target.checked)} />
          New patients may send their details online before their first visit
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {NUMBERS.map(([key, label, min, max]) => (
            <Field key={key} label={label}>
              <input type="number" required min={min} max={max} className={inputClass} value={form[key]} onChange={(e) => set(key)(e.target.value === "" ? "" : Number(e.target.value))} />
            </Field>
          ))}
        </div>
        <p className="text-[13px] text-muted-foreground">Activating from home with a text message needs an SMS provider, which is not connected yet.</p>
      </Panel>
      <ErrorNote error={save.error} />
      <Button type="submit" disabled={save.isPending}>
        Save rules
      </Button>
    </form>
  );
}
