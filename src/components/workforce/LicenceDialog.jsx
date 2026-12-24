import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveLicence } from "@/lib/hospital/credentials";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function LicenceDialog({
  staffId,
  staffName,
  licence,
  licenceId,
  defaults,
  bodies = [],
  onClose,
}) {
  const queryClient = useQueryClient();
  const submit = useAction(saveLicence);
  const [form, setForm] = useState({
    bodyCode: licence?.body_code || defaults?.bodyCode || bodies[0]?.code || "",
    licenceNumber: licence?.licence_number || defaults?.licenceNumber || "",
    licenceType: licence?.licence_type || "",
    specialistRegistration: licence?.specialist_registration || "",
    issueDate: licence?.issue_date || "",
    expiryDate: licence?.expiry_date || defaults?.expiryDate || "",
    renewalInProgress: !!licence?.renewal_in_progress,
    notes: licence?.notes || "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          id: licence?.id || licenceId || undefined,
          staffId,
          bodyCode: form.bodyCode,
          licenceNumber: form.licenceNumber,
          licenceType: form.licenceType || undefined,
          specialistRegistration: form.specialistRegistration || undefined,
          issueDate: form.issueDate || undefined,
          expiryDate: form.expiryDate,
          renewalInProgress: form.renewalInProgress,
          notes: form.notes || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Licence saved. It stays unverified until someone checks it.");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{licence || licenceId ? "Update licence" : "Add licence"} — {staffName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Regulator"
              hint={bodies.length ? undefined : "No professional body is set up for this facility yet."}
            >
              <SelectField className={inputClass} value={form.bodyCode} onChange={(e) => set("bodyCode", e.target.value)}>
                {bodies.map((b) => (
                  <option key={b.code} value={b.code}>{b.code} — {b.name}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="Licence number">
              <input className={inputClass} value={form.licenceNumber} onChange={(e) => set("licenceNumber", e.target.value)} maxLength={60} />
            </Field>
          </div>
          <Field label="Licence type">
            <input className={inputClass} value={form.licenceType} onChange={(e) => set("licenceType", e.target.value)} placeholder="Annual practising licence" maxLength={60} />
          </Field>
          <Field label="Specialist registration" hint="Optional — e.g. FWACS, FMCPaed.">
            <input className={inputClass} value={form.specialistRegistration} onChange={(e) => set("specialistRegistration", e.target.value)} maxLength={120} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Issued">
              <input type="date" className={inputClass} value={form.issueDate} onChange={(e) => set("issueDate", e.target.value)} />
            </Field>
            <Field label="Expires">
              <input type="date" className={inputClass} value={form.expiryDate} onChange={(e) => set("expiryDate", e.target.value)} required />
            </Field>
          </div>
          <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.renewalInProgress}
              onChange={(e) => set("renewalInProgress", e.target.checked)}
            />
            <span className="text-[12px] leading-relaxed text-muted-foreground">
              Renewal in progress with proof of payment uploaded — the facility's grace period applies.
            </span>
          </label>
          <Field label="Note">
            <textarea className={inputClass} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={400} />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending || !form.bodyCode || !form.licenceNumber || !form.expiryDate}
            >
              {mutation.isPending ? "Saving…" : "Save licence"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}