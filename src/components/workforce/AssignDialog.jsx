import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { removeAssignment, saveAssignment } from "@/lib/hospital/roster";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function AssignDialog({ roster, staff, templates, assignment, initial, canOverride, onClose }) {
  const queryClient = useQueryClient();
  const save = useAction(saveAssignment);
  const remove = useAction(removeAssignment);
  const [form, setForm] = useState({
    staffId: assignment?.staff_id || initial?.staffId || "",
    date: assignment?.date || initial?.date || roster.period_start,
    shiftTemplateId: assignment?.shift_template_id || templates[0]?.id || "",
    overrideReason: "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          rosterId: roster.id,
          staffId: form.staffId,
          date: form.date,
          shiftTemplateId: form.shiftTemplateId,
          overrideReason: form.overrideReason || undefined,
          replaceAssignmentId: assignment?.id,
        },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      if (result.warnings?.length) {
        toast.warning(`Saved with ${result.warnings.length} rule warning: ${result.warnings[0]}`);
      } else {
        toast.success("Shift assigned");
      }
      onClose();
    },
  });

  const removal = useMutation({
    mutationFn: () => remove({ data: { assignmentId: assignment.id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Shift removed");
      onClose();
    },
  });

  const needsOverride = !!mutation.error && canOverride;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{assignment ? "Change this shift" : "Assign a shift"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Staff member">
            <SelectField className={inputClass} value={form.staffId} onChange={(e) => set("staffId", e.target.value)}>
              <option value="">Choose…</option>
              {staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} — {p.role_key.replace(/_/g, " ")}
                  {p.grade ? ` (${p.grade})` : ""}
                </option>
              ))}
            </SelectField>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Date">
              <input
                type="date"
                className={inputClass}
                value={form.date}
                min={roster.period_start}
                max={roster.period_end}
                onChange={(e) => set("date", e.target.value)}
              />
            </Field>
            <Field label="Shift">
              <SelectField className={inputClass} value={form.shiftTemplateId} onChange={(e) => set("shiftTemplateId", e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} {t.name} ({t.start_time}–{t.end_time})
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>

          <ErrorNote error={mutation.error} />

          {needsOverride && (
            <Field label="Override reason" hint="Recorded against your name, and expires after 24 hours.">
              <input
                className={inputClass}
                value={form.overrideReason}
                onChange={(e) => set("overrideReason", e.target.value)}
                maxLength={300}
                placeholder="e.g. Licence renewal slip sighted at HR"
              />
            </Field>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {assignment ? (
              <Button variant="ghost" onClick={() => removal.mutate()} disabled={removal.isPending}>
                Remove shift
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button
                onClick={() => mutation.mutate()}
                disabled={mutation.isPending || !form.staffId || !form.shiftTemplateId}
              >
                {mutation.isPending ? "Checking rules…" : needsOverride ? "Save with override" : "Assign"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}