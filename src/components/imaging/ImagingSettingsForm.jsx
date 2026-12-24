import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { updateImagingSetting } from "@/lib/hospital/imaging";
import { MODALITY_META } from "@/lib/hospital/imagingReference";
import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function ImagingSettingsForm({ setting }) {
  const queryClient = useQueryClient();
  const submit = useAction(updateImagingSetting);
  const [form, setForm] = useState({
    pregnancyAgeMin: setting?.pregnancy_age_min ?? 12,
    pregnancyAgeMax: setting?.pregnancy_age_max ?? 55,
    contrastEgfrThreshold: setting?.contrast_egfr_threshold ?? 30,
    contrastCreatinineMaxDays: setting?.contrast_creatinine_max_days ?? 90,
    criticalEscalationMinutes: setting?.critical_escalation_minutes ?? 30,
    defaultTatHours: setting?.default_tat_hours ?? 24,
    preauthModalities: setting?.preauth_modalities || ["ct", "mri"],
    radiologistProtocol: !!setting?.radiologist_protocol,
    teleradiologyEnabled: !!setting?.teleradiology_enabled,
    viewerUrl: setting?.viewer_url || "",
    pacsWebBase: setting?.pacs_web_base || "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleModality = (key) =>
    set(
      "preauthModalities",
      form.preauthModalities.includes(key)
        ? form.preauthModalities.filter((m) => m !== key)
        : [...form.preauthModalities, key],
    );

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          pregnancyAgeMin: Number(form.pregnancyAgeMin),
          pregnancyAgeMax: Number(form.pregnancyAgeMax),
          contrastEgfrThreshold: Number(form.contrastEgfrThreshold),
          contrastCreatinineMaxDays: Number(form.contrastCreatinineMaxDays),
          criticalEscalationMinutes: Number(form.criticalEscalationMinutes),
          defaultTatHours: Number(form.defaultTatHours),
          preauthModalities: form.preauthModalities,
          radiologistProtocol: form.radiologistProtocol,
          teleradiologyEnabled: form.teleradiologyEnabled,
          viewerUrl: form.viewerUrl,
          pacsWebBase: form.pacsWebBase,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Imaging policy saved");
    },
  });

  return (
    <Panel title="Imaging policy" meta="per facility">
      <div className="space-y-3 px-5 py-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Pregnancy question from age">
            <input type="number" className={inputClass} value={form.pregnancyAgeMin} onChange={(e) => set("pregnancyAgeMin", e.target.value)} />
          </Field>
          <Field label="…up to age">
            <input type="number" className={inputClass} value={form.pregnancyAgeMax} onChange={(e) => set("pregnancyAgeMax", e.target.value)} />
          </Field>
          <Field label="eGFR threshold for contrast">
            <input type="number" className={inputClass} value={form.contrastEgfrThreshold} onChange={(e) => set("contrastEgfrThreshold", e.target.value)} />
          </Field>
          <Field label="Creatinine validity (days)">
            <input type="number" className={inputClass} value={form.contrastCreatinineMaxDays} onChange={(e) => set("contrastCreatinineMaxDays", e.target.value)} />
          </Field>
          <Field label="Critical escalation window (min)">
            <input type="number" className={inputClass} value={form.criticalEscalationMinutes} onChange={(e) => set("criticalEscalationMinutes", e.target.value)} />
          </Field>
          <Field label="Reporting target (hours)">
            <input type="number" className={inputClass} value={form.defaultTatHours} onChange={(e) => set("defaultTatHours", e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Pre-authorisation required for HMO patients
          </p>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(MODALITY_META).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => toggleModality(key)}
                className={
                  form.preauthModalities.includes(key)
                    ? "rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                    : "rounded-full border border-border bg-card px-2.5 py-1 text-[11px] hover:bg-muted"
                }
              >
                {MODALITY_META[key].label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-start gap-2 text-[12px] leading-relaxed">
          <input type="checkbox" className="mt-0.5" checked={form.radiologistProtocol} onChange={(e) => set("radiologistProtocol", e.target.checked)} />
          A radiologist must record a protocol before a study can be scheduled.
        </label>
        <label className="flex items-start gap-2 text-[12px] leading-relaxed">
          <input type="checkbox" className="mt-0.5" checked={form.teleradiologyEnabled} onChange={(e) => set("teleradiologyEnabled", e.target.checked)} />
          Allow external teleradiologists, limited to their assignment window.
        </label>

        <Field label="Web DICOM viewer URL" hint="OHIF or the vendor viewer. The app issues a token; the viewer reads images from the PACS.">
          <input className={inputClass} value={form.viewerUrl} onChange={(e) => set("viewerUrl", e.target.value)} maxLength={300} placeholder="https://viewer.example.org/" />
        </Field>
        <Field label="PACS DICOMweb base URL">
          <input className={inputClass} value={form.pacsWebBase} onChange={(e) => set("pacsWebBase", e.target.value)} maxLength={300} placeholder="https://orthanc.example.org/dicom-web" />
        </Field>

        <ErrorNote error={mutation.error} />
        <div className="flex justify-end">
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save policy"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}