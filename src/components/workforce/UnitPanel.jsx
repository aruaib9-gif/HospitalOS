import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveUnit } from "@/lib/hospital/workforceSettings";
import { CERT_LIBRARY } from "@/lib/hospital/workforceReference";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

const EMPTY = { name: "", code: "", unitType: "ward", bedCapacity: 0, requiredCertifications: [], headStaffId: "" };

export default function UnitPanel({ units = [], staff = [] }) {
  const queryClient = useQueryClient();
  const save = useAction(saveUnit);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: editingId || undefined,
          name: form.name,
          code: form.code || undefined,
          unitType: form.unitType,
          bedCapacity: Number(form.bedCapacity) || 0,
          requiredCertifications: form.requiredCertifications,
          headStaffId: form.headStaffId || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Unit saved");
      setForm(EMPTY);
      setEditingId(null);
    },
  });

  function edit(unit) {
    setEditingId(unit.id);
    setForm({
      name: unit.name,
      code: unit.code || "",
      unitType: unit.unit_type || "ward",
      bedCapacity: unit.bed_capacity || 0,
      requiredCertifications: unit.required_certifications || [],
      headStaffId: unit.head_staff_id || "",
    });
  }

  return (
    <div className="space-y-4 p-4">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Unit name">
          <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Code">
            <input className={inputClass} value={form.code} onChange={(e) => set("code", e.target.value.toUpperCase())} maxLength={12} placeholder="ICU" />
          </Field>
          <Field label="Beds">
            <input type="number" className={inputClass} value={form.bedCapacity} onChange={(e) => set("bedCapacity", e.target.value)} min={0} />
          </Field>
        </div>
        <Field label="Type">
          <SelectField className={inputClass} value={form.unitType} onChange={(e) => set("unitType", e.target.value)}>
            {["ward", "icu", "theatre", "opd", "emergency", "lab", "pharmacy", "imaging", "other"].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </SelectField>
        </Field>
        <Field label="Unit manager">
          <SelectField className={inputClass} value={form.headStaffId} onChange={(e) => set("headStaffId", e.target.value)}>
            <option value="">Not set</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </SelectField>
        </Field>
      </div>

      <Field label="Certifications required to work this unit" hint="e.g. ICU requires ACLS. Rostering refuses anyone without it.">
        <div className="flex flex-wrap gap-1.5">
          {CERT_LIBRARY.map((cert) => {
            const on = form.requiredCertifications.includes(cert.code);
            return (
              <button
                key={cert.code}
                type="button"
                onClick={() =>
                  set(
                    "requiredCertifications",
                    on
                      ? form.requiredCertifications.filter((c) => c !== cert.code)
                      : [...form.requiredCertifications, cert.code],
                  )
                }
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
              >
                {cert.code}
              </button>
            );
          })}
        </div>
      </Field>

      <ErrorNote error={mutation.error} />
      <div className="flex gap-2">
        <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || form.name.trim().length < 2}>
          {editingId ? "Save unit" : "Add unit"}
        </Button>
        {editingId && (
          <Button variant="ghost" onClick={() => { setEditingId(null); setForm(EMPTY); }}>Cancel</Button>
        )}
      </div>

      <ul className="divide-y divide-border rounded-lg border border-border">
        {units.length === 0 && <li className="px-3 py-3 text-[12px] text-muted-foreground">No units yet.</li>}
        {units.map((unit) => (
          <li key={unit.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="text-[12px] font-medium">{unit.name}</span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{unit.code}</span>
            <span className="text-[11px] text-muted-foreground">{unit.unit_type} · {unit.bed_capacity || 0} beds</span>
            {(unit.required_certifications || []).map((c) => (
              <span key={c} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[9.5px] uppercase text-muted-foreground">{c}</span>
            ))}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => edit(unit)}>Edit</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}