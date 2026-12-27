import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { refreshSetup } from "@/lib/hospital/refresh";
import { CERT_LIBRARY, UNIT_TYPES } from "@/lib/hospital/workforceReference";
import { saveDepartmentRoster } from "@/lib/hospital/workforceSettings";
import SelectField from "@/components/ui/select-field";

export default function DepartmentRosterForm({ department, staff, onDone }) {
  const queryClient = useQueryClient();
  const save = useAction(saveDepartmentRoster);
  const [form, setForm] = useState({
    unitType: department.unit_type || "other",
    bedCapacity: department.bed_capacity || 0,
    requiredCertifications: department.required_certifications || [],
    headStaffId: department.head_staff_id || "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const toggle = (code) => set("requiredCertifications", form.requiredCertifications.includes(code) ? form.requiredCertifications.filter((c) => c !== code) : [...form.requiredCertifications, code]);

  const mutation = useMutation({
    mutationFn: () => save({ data: { id: department.id, ...form, bedCapacity: Number(form.bedCapacity) || 0 } }),
    onSuccess: () => {
      refreshSetup(queryClient);
      toast.success(`${department.name} saved`);
      onDone();
    },
  });

  return (
    <div className="mt-3 space-y-3 pb-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Type">
          <SelectField className={inputClass} value={form.unitType} onChange={(e) => set("unitType", e.target.value)}>
            {UNIT_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </SelectField>
        </Field>
        <Field label="Beds">
          <input type="number" min={0} max={500} className={inputClass} value={form.bedCapacity} onChange={(e) => set("bedCapacity", e.target.value)} />
        </Field>
        <Field label="Head of department" hint="Can build this department's roster.">
          <SelectField className={inputClass} value={form.headStaffId} onChange={(e) => set("headStaffId", e.target.value)}>
            <option value="">Not set</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </SelectField>
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-[11px] text-muted-foreground">Certifications needed to work here. Rostering refuses anyone without them.</legend>
        <div className="flex flex-wrap gap-1.5">
          {CERT_LIBRARY.map(({ code, name }) => {
            const on = form.requiredCertifications.includes(code);
            return (
              <button
                key={code}
                type="button"
                title={name}
                aria-pressed={on}
                onClick={() => toggle(code)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
              >
                {code}
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorNote error={mutation.error} />
      <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        {mutation.isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
