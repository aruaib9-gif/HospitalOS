import { useState } from "react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { saveServiceRules } from "@/lib/portal/serviceRules";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

const NUMBERS = {
  survey_hours: ["Ask this long after a visit (hours)", 24],
  ack_days: ["Acknowledge a complaint within (working days)", 10],
  complaint_days: ["Answer a complaint within (working days)", 90],
  data_days: ["Answer a data request within (days)", 90],
  copy_days: ["Copy can be downloaded for (days)", 90],
  retention_years: ["Keep clinical records for (years)", 50],
};

export default function ServiceRulesForm({ rules, phone, staff }) {
  const [form, setForm] = useState({ ...rules, emergency_phone: rules.emergency_phone || phone, urgent_words: rules.urgent_words.join("\n"), naira: rules.report_fee_kobo / 100 });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const save = usePortalAction(saveServiceRules, () => toast.success("Rules saved"));
  const number = (key) => (
    <Field key={key} label={NUMBERS[key][0]}>
      <input type="number" required min={1} max={NUMBERS[key][1]} className={inputClass} value={form[key]} onChange={set(key)} />
    </Field>
  );
  const owner = (key, label, fallback) => (
    <Field label={label}>
      <SelectField className={inputClass} value={form[key]} onChange={set(key)}>
        <option value="">{fallback}</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </SelectField>
    </Field>
  );

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const { naira, ...rest } = form;
        save.mutate({
          ...rest,
          ...Object.fromEntries(Object.keys(NUMBERS).map((key) => [key, Number(form[key])])),
          urgent_words: form.urgent_words.split("\n").map((w) => w.trim()).filter(Boolean),
          report_fee_kobo: Math.round(Number(naira || 0) * 100),
        });
      }}
    >
      <Panel title="Emergencies" bodyClassName="space-y-4 p-5">
        <Field label="Emergency number" hint="Shown before every message. It must be answered day and night.">
          <input required type="tel" className={inputClass} value={form.emergency_phone} onChange={set("emergency_phone")} />
        </Field>
        <Field label="Extra urgent words" hint="One per line. English and Pidgin words for chest pain, bleeding, breathing, suicide, fits, stroke and labour are already covered. Add Yoruba, Hausa or Igbo words here.">
          <textarea rows={4} className={inputClass} value={form.urgent_words} onChange={set("urgent_words")} />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.named_clinicians} onChange={set("named_clinicians")} />
          Patients may ask for one doctor in a team. The whole team still sees the message.
        </label>
      </Panel>
      <Panel title="Feedback and complaints" bodyClassName="space-y-4 p-5">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.survey_on} onChange={set("survey_on")} />
          Ask patients how their visit went
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {["survey_hours", "ack_days", "complaint_days"].map(number)}
          {owner("complaint_owner_id", "Complaints go to", "Medical director, or an administrator")}
        </div>
      </Panel>
      <Panel title="Data requests" bodyClassName="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {number("data_days")}
          {owner("data_owner_id", "Requests go to", "Privacy officer, or a records officer")}
          {number("copy_days")}
          <Field label="Fee for a report to someone else (naira)" hint="0 for free. Copies and corrections are always free.">
            <input type="number" min={0} step="0.01" className={inputClass} value={form.naira} onChange={set("naira")} />
          </Field>
          {number("retention_years")}
        </div>
        <p className="text-[12px] text-muted-foreground">Counted from the last visit, or from the 18th birthday for a child. Ask your data protection officer to confirm the number of years and the {form.data_days}-day limit.</p>
      </Panel>
      <ErrorNote error={save.error} />
      <Button type="submit" disabled={save.isPending}>
        Save rules
      </Button>
    </form>
  );
}
