import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveImagingProcedure } from "@/lib/hospital/imaging";
import { MODALITY_META, REPORT_TEMPLATES } from "@/lib/hospital/imagingReference";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function ProcedureDialog({ procedure, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(saveImagingProcedure);
  const [form, setForm] = useState({
    code: procedure?.code || "",
    name: procedure?.name || "",
    modality: procedure?.modality || "xray",
    bodyPart: procedure?.body_part || "",
    contrast: !!procedure?.contrast,
    requiresPregnancyCheck: !!procedure?.requires_pregnancy_check,
    prepInstructions: procedure?.prep_instructions || "",
    durationMinutes: procedure?.duration_minutes || 15,
    priceNaira: procedure ? Number(procedure.price_kobo) / 100 : 0,
    reportTemplate: procedure?.report_template || "generic",
    isActive: procedure ? procedure.is_active !== false : true,
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          id: procedure?.id,
          code: form.code,
          name: form.name,
          modality: form.modality,
          bodyPart: form.bodyPart || undefined,
          contrast: form.contrast,
          ionising: MODALITY_META[form.modality].ionising,
          requiresPregnancyCheck: form.requiresPregnancyCheck,
          prepInstructions: form.prepInstructions || undefined,
          durationMinutes: Number(form.durationMinutes) || 15,
          priceKobo: Math.round(Number(form.priceNaira) * 100) || 0,
          reportTemplate: form.reportTemplate,
          isActive: form.isActive,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Saved");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{procedure ? "Edit procedure" : "New procedure"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Code">
              <input className={inputClass} value={form.code} onChange={(e) => set("code", e.target.value)} maxLength={40} />
            </Field>
            <Field label="Modality">
              <SelectField className={inputClass} value={form.modality} onChange={(e) => set("modality", e.target.value)}>
                {Object.keys(MODALITY_META).map((key) => (
                  <option key={key} value={key}>{MODALITY_META[key].label}</option>
                ))}
              </SelectField>
            </Field>
          </div>
          <Field label="Name">
            <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Body part">
              <input className={inputClass} value={form.bodyPart} onChange={(e) => set("bodyPart", e.target.value)} maxLength={60} />
            </Field>
            <Field label="Price (₦)">
              <input type="number" className={inputClass} value={form.priceNaira} onChange={(e) => set("priceNaira", e.target.value)} />
            </Field>
          </div>
          <Field label="Preparation">
            <textarea className={inputClass} rows={2} value={form.prepInstructions} onChange={(e) => set("prepInstructions", e.target.value)} maxLength={400} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Expected duration (min)">
              <input type="number" className={inputClass} value={form.durationMinutes} onChange={(e) => set("durationMinutes", e.target.value)} />
            </Field>
            <Field label="Report template">
              <SelectField className={inputClass} value={form.reportTemplate} onChange={(e) => set("reportTemplate", e.target.value)}>
                {REPORT_TEMPLATES.map((template) => (
                  <option key={template.code} value={template.code}>{template.name}</option>
                ))}
              </SelectField>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={form.contrast} onChange={(e) => set("contrast", e.target.checked)} />
            Uses contrast
          </label>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={form.requiresPregnancyCheck} onChange={(e) => set("requiresPregnancyCheck", e.target.checked)} />
            Ask pregnancy status before ordering
          </label>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
            Available for ordering
          </label>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={!form.code || !form.name || mutation.isPending}>
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}