import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveWorkforceSetting } from "@/lib/hospital/workforceSettings";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

export default function FatiguePanel({ setting }) {
  const queryClient = useQueryClient();
  const save = useAction(saveWorkforceSetting);
  const [form, setForm] = useState({
    licenceEnforcement: setting.licence_enforcement || "block",
    licenceGraceDays: Number(setting.licence_grace_days) || 0,
    onDutyAccess: !!setting.on_duty_access,
    onDutyGraceMinutes: Number(setting.on_duty_grace_minutes) || 60,
    expiryAlertDays: (setting.expiry_alert_days || [90, 60, 30, 7]).join(", "),
    maxHoursWeek: Number(setting.max_hours_week) || 48,
    minRestHours: Number(setting.min_rest_hours) || 11,
    maxConsecutiveNights: Number(setting.max_consecutive_nights) || 4,
    maxConsecutiveDays: Number(setting.max_consecutive_days) || 6,
    postCallOff: setting.post_call_off !== false,
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          licenceEnforcement: form.licenceEnforcement,
          licenceGraceDays: Number(form.licenceGraceDays) || 0,
          onDutyAccess: form.onDutyAccess,
          onDutyGraceMinutes: Number(form.onDutyGraceMinutes) || 0,
          expiryAlertDays: String(form.expiryAlertDays)
            .split(",")
            .map((v) => Number(v.trim()))
            .filter((v) => Number.isFinite(v) && v > 0)
            .slice(0, 6),
          maxHoursWeek: Number(form.maxHoursWeek) || 48,
          minRestHours: Number(form.minRestHours) || 11,
          maxConsecutiveNights: Number(form.maxConsecutiveNights) || 4,
          maxConsecutiveDays: Number(form.maxConsecutiveDays) || 6,
          postCallOff: form.postCallOff,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Workforce policy saved");
    },
  });

  return (
    <div className="space-y-3 p-4">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Expired or unverified licence" hint="Block stops clinical signing and rostering. Warn allows a medical-director override.">
          <SelectField className={inputClass} value={form.licenceEnforcement} onChange={(e) => set("licenceEnforcement", e.target.value)}>
            <option value="block">Block (recommended)</option>
            <option value="warn">Warn and allow override</option>
          </SelectField>
        </Field>
        <Field label="Renewal grace (days)" hint="Only with renewal proof uploaded and verified.">
          <input type="number" className={inputClass} min={0} max={90} value={form.licenceGraceDays} onChange={(e) => set("licenceGraceDays", e.target.value)} />
        </Field>
        <Field label="Expiry alerts (days before)" hint="Comma separated, e.g. 90, 60, 30, 7.">
          <input className={inputClass} value={form.expiryAlertDays} onChange={(e) => set("expiryAlertDays", e.target.value)} />
        </Field>
        <Field label="Minimum rest between shifts (hours)">
          <input type="number" className={inputClass} min={4} max={24} value={form.minRestHours} onChange={(e) => set("minRestHours", e.target.value)} />
        </Field>
        <Field label="Maximum hours per week">
          <input type="number" className={inputClass} min={24} max={100} value={form.maxHoursWeek} onChange={(e) => set("maxHoursWeek", e.target.value)} />
        </Field>
        <Field label="Maximum consecutive nights">
          <input type="number" className={inputClass} min={1} max={14} value={form.maxConsecutiveNights} onChange={(e) => set("maxConsecutiveNights", e.target.value)} />
        </Field>
        <Field label="Maximum consecutive working days">
          <input type="number" className={inputClass} min={1} max={21} value={form.maxConsecutiveDays} onChange={(e) => set("maxConsecutiveDays", e.target.value)} />
        </Field>
        <Field label="On-duty access (minutes after shift)">
          <input type="number" className={inputClass} min={0} max={240} value={form.onDutyGraceMinutes} onChange={(e) => set("onDutyGraceMinutes", e.target.value)} />
        </Field>
      </div>

      <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2">
        <input type="checkbox" className="mt-0.5" checked={form.postCallOff} onChange={(e) => set("postCallOff", e.target.checked)} />
        <span className="text-[12px] leading-relaxed text-muted-foreground">The day after a 24-hour call is off duty.</span>
      </label>

      <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2">
        <input type="checkbox" className="mt-0.5" checked={form.onDutyAccess} onChange={(e) => set("onDutyAccess", e.target.checked)} />
        <span className="text-[12px] leading-relaxed text-muted-foreground">
          Being on duty in a unit grants access to that unit&apos;s current patients for the shift plus the grace period. Off duty, staff need an existing care relationship or break-glass.
        </span>
      </label>

      <ErrorNote error={mutation.error} />
      <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        {mutation.isPending ? "Saving…" : "Save policy"}
      </Button>
    </div>
  );
}