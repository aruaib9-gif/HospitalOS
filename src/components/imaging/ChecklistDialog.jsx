import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveSafetyChecklist } from "@/lib/hospital/imaging";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function ChecklistDialog({ order, checklist, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(saveSafetyChecklist);
  const [form, setForm] = useState({
    twoIdentifierCheck: !!checklist?.two_identifier_check,
    identifierValue: checklist?.identifier_value || "",
    pregnancyAnswer: checklist?.pregnancy_answer || "not_asked",
    metalScreen: !!checklist?.metal_screen,
    implantDetails: checklist?.implant_details || "",
    contrastAllergy: !!checklist?.contrast_allergy,
    creatinineValue: checklist?.creatinine_value ?? "",
    creatinineUnit: checklist?.creatinine_unit || "mg/dL",
    creatinineDate: checklist?.creatinine_date || "",
    egfrValue: checklist?.egfr_value ?? "",
    consent: !!checklist?.consent,
    notes: checklist?.notes || "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          orderId: order.id,
          twoIdentifierCheck: form.twoIdentifierCheck,
          identifierValue: form.identifierValue || undefined,
          pregnancyAnswer: form.pregnancyAnswer,
          metalScreen: form.metalScreen,
          implantDetails: form.implantDetails || undefined,
          contrastAllergy: form.contrastAllergy,
          creatinineValue: form.creatinineValue === "" ? undefined : Number(form.creatinineValue),
          creatinineUnit: form.creatinineUnit,
          creatinineDate: form.creatinineDate || undefined,
          egfrValue: form.egfrValue === "" ? undefined : Number(form.egfrValue),
          consent: form.consent,
          notes: form.notes || undefined,
        },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      if (result.blocks?.length) {
        toast.warning("Saved, but the study is still blocked");
      } else {
        toast.success(`Checklist passed${result.order?.accession_number ? ` · accession ${result.order.accession_number}` : ""}`);
        onClose();
      }
    },
  });

  const blocks = mutation.data?.blocks || checklist?.blocking_reasons || [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Safety checklist — {order?.procedure_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {order?.patient_name} · {order?.mrn}
            {order?.laterality && order.laterality !== "none" ? ` · ${order.laterality.toUpperCase()}` : ""}
          </p>

          <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2.5">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.twoIdentifierCheck}
              onChange={(e) => set("twoIdentifierCheck", e.target.checked)}
            />
            <span className="text-[12px] leading-relaxed">
              <span className="font-medium">Two identifiers checked</span> — name and MRN read back from the patient.
            </span>
          </label>
          <Field label="Identifier read back">
            <input className={inputClass} value={form.identifierValue} onChange={(e) => set("identifierValue", e.target.value)} placeholder="MRN or full name as confirmed" />
          </Field>

          {order?.modality === "mri" && (
            <>
              <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2.5">
                <input type="checkbox" className="mt-0.5" checked={form.metalScreen} onChange={(e) => set("metalScreen", e.target.checked)} />
                <span className="text-[12px] leading-relaxed">
                  <span className="font-medium">Metal and implant screen completed</span> — required before MRI.
                </span>
              </label>
              <Field label="Implants or metal found">
                <input className={inputClass} value={form.implantDetails} onChange={(e) => set("implantDetails", e.target.value)} />
              </Field>
            </>
          )}

          <Field label="Pregnancy">
            <SelectField className={inputClass} value={form.pregnancyAnswer} onChange={(e) => set("pregnancyAnswer", e.target.value)}>
              <option value="not_asked">Not asked / not applicable</option>
              <option value="not_pregnant">Not pregnant</option>
              <option value="possibly_pregnant">Possibly pregnant</option>
              <option value="pregnant">Pregnant</option>
            </SelectField>
          </Field>

          {order?.contrast && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Contrast
              </p>
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)} />
                Consent for intravenous contrast recorded
              </label>
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={form.contrastAllergy} onChange={(e) => set("contrastAllergy", e.target.checked)} />
                Documented contrast allergy
              </label>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Creatinine">
                  <input type="number" step="0.01" className={inputClass} value={form.creatinineValue} onChange={(e) => set("creatinineValue", e.target.value)} />
                </Field>
                <Field label="eGFR">
                  <input type="number" step="0.1" className={inputClass} value={form.egfrValue} onChange={(e) => set("egfrValue", e.target.value)} />
                </Field>
              </div>
              <Field label="Creatinine date">
                <input type="date" className={inputClass} value={form.creatinineDate} onChange={(e) => set("creatinineDate", e.target.value)} />
              </Field>
            </div>
          )}

          <Field label="Notes">
            <textarea className={inputClass} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={400} />
          </Field>

          {blocks.length > 0 && (
            <div className="rounded-lg border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.05] px-3 py-2.5">
              <p className="mb-1 font-mono text-[9.5px] uppercase tracking-[0.16em] text-[hsl(var(--critical))]">
                Still blocking
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed">
                {blocks.map((block) => <li key={block}>{block}</li>)}
              </ul>
            </div>
          )}

          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save checklist"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}