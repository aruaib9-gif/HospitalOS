import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { requestImageRelease } from "@/lib/hospital/imagingReporting";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function ReleaseDialog({ order, onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(requestImageRelease);
  const [form, setForm] = useState({
    recipientType: "patient",
    recipientName: "",
    recipientFacility: "",
    method: "secure_link",
    identityChecked: false,
    identityDocument: "",
    reason: "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          orderId: order.id,
          recipientType: form.recipientType,
          recipientName: form.recipientName,
          recipientFacility: form.recipientFacility || undefined,
          method: form.method,
          identityChecked: form.identityChecked,
          identityDocument: form.identityDocument || undefined,
          reason: form.reason,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Release request logged for approval");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Release images — {order?.procedure_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {order?.patient_name} · accession {order?.accession_number || order?.order_number}
          </p>
          <Field label="Recipient">
            <SelectField className={inputClass} value={form.recipientType} onChange={(e) => set("recipientType", e.target.value)}>
              <option value="patient">The patient</option>
              <option value="external_provider">Another provider</option>
            </SelectField>
          </Field>
          <Field label="Name on the identification">
            <input className={inputClass} value={form.recipientName} onChange={(e) => set("recipientName", e.target.value)} maxLength={120} />
          </Field>
          {form.recipientType === "external_provider" && (
            <Field label="Receiving facility">
              <input className={inputClass} value={form.recipientFacility} onChange={(e) => set("recipientFacility", e.target.value)} maxLength={120} />
            </Field>
          )}
          <Field label="Method">
            <SelectField className={inputClass} value={form.method} onChange={(e) => set("method", e.target.value)}>
              <option value="secure_link">Time-limited secure link</option>
              <option value="cd">CD</option>
              <option value="usb">USB</option>
            </SelectField>
          </Field>
          <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2.5">
            <input type="checkbox" className="mt-0.5" checked={form.identityChecked} onChange={(e) => set("identityChecked", e.target.checked)} />
            <span className="text-[12px] leading-relaxed">
              <span className="font-medium">Identity checked</span> against a photo identification. Required before any release.
            </span>
          </label>
          <Field label="Identification presented">
            <input className={inputClass} value={form.identityDocument} onChange={(e) => set("identityDocument", e.target.value)} placeholder="NIN slip, driver's licence, staff ID…" maxLength={120} />
          </Field>
          <Field label="Reason">
            <textarea className={inputClass} rows={2} value={form.reason} onChange={(e) => set("reason", e.target.value)} maxLength={300} />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button
              onClick={() => mutation.mutate()}
              disabled={!form.identityChecked || form.recipientName.trim().length < 2 || form.reason.trim().length < 3 || mutation.isPending}
            >
              {mutation.isPending ? "Saving…" : "Request release"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}