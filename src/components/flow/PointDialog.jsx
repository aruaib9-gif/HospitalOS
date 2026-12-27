import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import CheckGroup from "@/components/flow/CheckGroup";
import { saveServicePoint } from "@/lib/hospital/flowAdmin";
import { MODALITY_NAMES, SERVICE_TYPES } from "@/lib/hospital/flowCore";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import SelectField from "@/components/ui/select-field";

const SERVICES = Object.entries(SERVICE_TYPES).map(([id, t]) => ({ id, name: t.label }));
const MODALITIES = Object.entries(MODALITY_NAMES).map(([id, name]) => ({ id, name }));

export default function PointDialog({ point, setup, onClose }) {
  const [form, setForm] = useState({
    name: point?.name || "",
    service_types: point?.service_types || [],
    clinic_ids: point?.clinic_ids || [],
    modalities: point?.modalities || [],
    branch_id: point?.branch_id || (setup.branches.length === 1 ? setup.branches[0].id : ""),
    unit_id: point?.unit_id || "",
    floor: point?.floor || "",
    directions: point?.directions || "",
    auto_call: !!point?.auto_call,
    sort_order: point?.sort_order ?? (setup.points.length + 1) * 10,
  });
  const save = useFlowAction(saveServicePoint, { onSuccess: onClose });
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const text = (key) => ({ className: inputClass, value: form[key], onChange: (e) => set(key)(e.target.value) });
  const seesDoctor = form.service_types.some((t) => ["consultation", "review"].includes(t));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{point ? `Edit ${point.name}` : "Add a room or desk"}</DialogTitle>
          <DialogDescription>Patients see the name, floor and directions when they are called.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ ...form, ...(point ? { id: point.id } : {}) });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <input {...text("name")} required minLength={2} maxLength={60} placeholder="Consulting Room 4" />
            </Field>
            <Field label="Floor">
              <input {...text("floor")} maxLength={40} placeholder="1st floor" />
            </Field>
          </div>
          <Field label="Directions">
            <input {...text("directions")} maxLength={200} placeholder="Up the stairs, second door on the left" />
          </Field>
          <CheckGroup legend="Services delivered here" options={SERVICES} value={form.service_types} onChange={set("service_types")} />
          {seesDoctor && setup.clinics.length > 0 && <CheckGroup legend="Clinics" hint="None ticked means every clinic." options={setup.clinics} value={form.clinic_ids} onChange={set("clinic_ids")} />}
          {form.service_types.includes("imaging") && <CheckGroup legend="Imaging" hint="None ticked means every kind." options={MODALITIES} value={form.modalities} onChange={set("modalities")} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Branch">
              <SelectField {...text("branch_id")}>
                <option value="">All branches</option>
                {setup.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Department" hint="Suggests this room to staff on shift.">
              <SelectField {...text("unit_id")}>
                <option value="">None</option>
                {setup.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={form.auto_call} onChange={(e) => set("auto_call")(e.target.checked)} />
            Call the next patient automatically when the room is free
          </label>
          <ErrorNote error={save.error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !form.service_types.length}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
