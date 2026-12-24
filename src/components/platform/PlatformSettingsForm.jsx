import { useState } from "react";
import { useAction } from "@/lib/rpc";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { savePlatformSetting } from "@/lib/hospital/platform";
import { usePlatformSetting } from "@/lib/hospital/queries";
import SelectField from "@/components/ui/select-field";

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
      />
      <span>
        <span className="block text-[12.5px] font-medium text-foreground">{label}</span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

export default function PlatformSettingsForm() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = usePlatformSetting();
  const save = useAction(savePlatformSetting);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const setting = data?.setting;
  const plans = data?.plans || [];

  const value = form || {
    default_plan_key: setting?.default_plan_key || "professional",
    trial_days: String(setting?.trial_days ?? 30),
    require_mfa: setting?.require_mfa !== false,
    idle_timeout_minutes: String(setting?.idle_timeout_minutes ?? 15),
    auto_approve: !!setting?.auto_approve,
    support_email: setting?.support_email || "",
    support_phone: setting?.support_phone || "",
    notes: setting?.notes || "",
  };
  const set = (patch) => setForm({ ...value, ...patch });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      await save({
        data: {
          default_plan_key: value.default_plan_key,
          trial_days: Number(value.trial_days),
          require_mfa: value.require_mfa,
          idle_timeout_minutes: Number(value.idle_timeout_minutes),
          auto_approve: value.auto_approve,
          support_email: value.support_email,
          support_phone: value.support_phone,
          notes: value.notes,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["hos", "platform"] });
      setForm(null);
      toast.success("Provisioning defaults saved.");
    } catch (e) {
      setSaveError(e);
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) {
    return <p className="text-[12.5px] text-muted-foreground">Loading platform settings…</p>;
  }
  if (error) return <ErrorNote error={error} />;

  return (
    <form onSubmit={submit} className="space-y-4">
      <Panel title="New facility defaults" bodyClassName="space-y-3 p-5">
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          These apply to facilities registered from now on. Existing facilities keep their own setup;
          change one from its Setup dialog.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Starting plan" hint="Its modules and limits follow the plan">
            <SelectField
              className={inputClass}
              value={value.default_plan_key}
              onChange={(e) => set({ default_plan_key: e.target.value })}
            >
              {plans.length === 0 && <option value={value.default_plan_key}>No plans seeded</option>}
              {plans.map((plan) => (
                <option key={plan.key} value={plan.key}>
                  {plan.name}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field
            label="Trial length (days)"
            hint="Applies to every new facility and overrides the plan's own trial length"
          >
            <input
              className={inputClass}
              type="number"
              min={0}
              max={365}
              value={value.trial_days}
              onChange={(e) => set({ trial_days: e.target.value })}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Idle timeout (minutes)" hint="Sign-out after inactivity">
            <input
              className={inputClass}
              type="number"
              min={5}
              max={120}
              value={value.idle_timeout_minutes}
              onChange={(e) => set({ idle_timeout_minutes: e.target.value })}
            />
          </Field>
          <div className="space-y-2">
            <Toggle
              label="Require MFA"
              hint="For clinical access at new facilities"
              checked={value.require_mfa}
              onChange={(v) => set({ require_mfa: v })}
            />
            <Toggle
              label="Approve automatically"
              hint="Off keeps new facilities pending until you approve them"
              checked={value.auto_approve}
              onChange={(v) => set({ auto_approve: v })}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Support email" hint="Shown to facilities on plan and access screens">
            <input
              className={inputClass}
              type="email"
              value={value.support_email}
              onChange={(e) => set({ support_email: e.target.value })}
            />
          </Field>
          <Field label="Support phone">
            <input
              className={inputClass}
              value={value.support_phone}
              onChange={(e) => set({ support_phone: e.target.value })}
            />
          </Field>
        </div>

        <Field label="Internal notes">
          <textarea
            className={inputClass}
            rows={2}
            value={value.notes}
            onChange={(e) => set({ notes: e.target.value })}
          />
        </Field>

        {saveError && <ErrorNote error={saveError} />}

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {setting?.updated_by_name
              ? `Last saved by ${setting.updated_by_name}`
              : "Not yet customised"}
          </p>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save defaults"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}