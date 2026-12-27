import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveShiftTemplate, saveStaffingRequirement } from "@/lib/hospital/workforceSettings";
import { CERT_LIBRARY } from "@/lib/hospital/workforceReference";
import { ASSIGNABLE_ROLES } from "@/lib/hospital/rbac";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

const CLINICAL_ROLES = ASSIGNABLE_ROLES.filter((r) => r.is_clinical);

export default function ShiftPanel({ units = [], templates = [], requirements = [] }) {
  const queryClient = useQueryClient();
  const saveShift = useAction(saveShiftTemplate);
  const saveRequirement = useAction(saveStaffingRequirement);
  const [unitId, setUnitId] = useState(units[0]?.id || "");
  const [shift, setShift] = useState({ code: "", name: "", kind: "day", startTime: "08:00", endTime: "14:00", roleKey: "nurse" });
  const [req, setReq] = useState({ shiftTemplateId: "", roleKey: "nurse", minStaff: 1, requiredCertification: "" });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });

  const shiftMutation = useMutation({
    mutationFn: () =>
      saveShift({
        data: {
          unitId,
          code: shift.code,
          name: shift.name,
          kind: shift.kind,
          startTime: shift.startTime,
          endTime: shift.endTime,
          roleKey: shift.roleKey || undefined,
        },
      }),
    onSuccess: () => {
      refresh();
      toast.success("Shift template added");
      setShift((prev) => ({ ...prev, code: "", name: "" }));
    },
  });

  const reqMutation = useMutation({
    mutationFn: () =>
      saveRequirement({
        data: {
          unitId,
          shiftTemplateId: req.shiftTemplateId,
          roleKey: req.roleKey,
          minStaff: Number(req.minStaff) || 1,
          requiredCertification: req.requiredCertification || undefined,
        },
      }),
    onSuccess: () => {
      refresh();
      toast.success("Minimum staffing saved");
      setReq((prev) => ({ ...prev, requiredCertification: "" }));
    },
  });

  const unitTemplates = templates.filter((t) => t.unit_id === unitId);
  const unitRequirements = requirements.filter((r) => r.unit_id === unitId);

  return (
    <div className="space-y-4 p-4">
      <Field label="Department">
        <SelectField className={inputClass} value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </SelectField>
      </Field>

      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 font-heading text-[12px] font-semibold">Shift templates</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Code">
              <input className={inputClass} value={shift.code} onChange={(e) => setShift((p) => ({ ...p, code: e.target.value.toUpperCase() }))} maxLength={8} placeholder="N" />
            </Field>
            <Field label="Kind">
              <SelectField className={inputClass} value={shift.kind} onChange={(e) => setShift((p) => ({ ...p, kind: e.target.value }))}>
                {["day", "evening", "night", "call", "post_call"].map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </SelectField>
            </Field>
          </div>
          <Field label="Name">
            <input className={inputClass} value={shift.name} onChange={(e) => setShift((p) => ({ ...p, name: e.target.value }))} maxLength={40} placeholder="Night shift" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Starts">
              <input type="time" className={inputClass} value={shift.startTime} onChange={(e) => setShift((p) => ({ ...p, startTime: e.target.value }))} />
            </Field>
            <Field label="Ends">
              <input type="time" className={inputClass} value={shift.endTime} onChange={(e) => setShift((p) => ({ ...p, endTime: e.target.value }))} />
            </Field>
          </div>
          <Field label="For role">
            <SelectField className={inputClass} value={shift.roleKey} onChange={(e) => setShift((p) => ({ ...p, roleKey: e.target.value }))}>
              {CLINICAL_ROLES.map((r) => (
                <option key={r.key} value={r.key}>{r.name}</option>
              ))}
            </SelectField>
          </Field>
        </div>
        <ErrorNote error={shiftMutation.error} />
        <Button size="sm" className="mt-2" onClick={() => shiftMutation.mutate()} disabled={shiftMutation.isPending || !unitId || !shift.code || !shift.name}>
          Add shift template
        </Button>

        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {unitTemplates.length === 0 && <li className="px-3 py-2 text-[11.5px] text-muted-foreground">No shifts for this department yet.</li>}
          {unitTemplates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <span className="font-mono text-[11px] font-semibold">{t.code}</span>
              <span className="text-[11.5px]">{t.name}</span>
              <span className="font-mono text-[10.5px] text-muted-foreground">{t.start_time}–{t.end_time} · {t.duration_hours}h · {t.kind}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 font-heading text-[12px] font-semibold">Minimum staffing</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Shift">
            <SelectField className={inputClass} value={req.shiftTemplateId} onChange={(e) => setReq((p) => ({ ...p, shiftTemplateId: e.target.value }))}>
              <option value="">Choose…</option>
              {unitTemplates.map((t) => (
                <option key={t.id} value={t.id}>{t.code} {t.name}</option>
              ))}
            </SelectField>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Role">
              <SelectField className={inputClass} value={req.roleKey} onChange={(e) => setReq((p) => ({ ...p, roleKey: e.target.value }))}>
                {CLINICAL_ROLES.map((r) => (
                  <option key={r.key} value={r.key}>{r.name}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="Minimum">
              <input type="number" className={inputClass} value={req.minStaff} min={0} onChange={(e) => setReq((p) => ({ ...p, minStaff: e.target.value }))} />
            </Field>
          </div>
          <Field label="Certification required">
            <SelectField className={inputClass} value={req.requiredCertification} onChange={(e) => setReq((p) => ({ ...p, requiredCertification: e.target.value }))}>
              <option value="">None</option>
              {CERT_LIBRARY.map((c) => (
                <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
              ))}
            </SelectField>
          </Field>
        </div>
        <ErrorNote error={reqMutation.error} />
        <Button size="sm" className="mt-2" onClick={() => reqMutation.mutate()} disabled={reqMutation.isPending || !req.shiftTemplateId}>
          Add requirement
        </Button>

        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {unitRequirements.length === 0 && <li className="px-3 py-2 text-[11.5px] text-muted-foreground">No minimum staffing set — the roster will not show gaps.</li>}
          {unitRequirements.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <span className="font-mono text-[11px]">{unitTemplates.find((t) => t.id === r.shift_template_id)?.code || "—"}</span>
              <span className="text-[11.5px]">{r.min_staff} × {r.role_key.replace(/_/g, " ")}</span>
              {r.required_certification && (
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[9.5px] uppercase text-muted-foreground">{r.required_certification}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}