import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveCertification } from "@/lib/hospital/credentials";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function CertificationDialog({ staffId, certification, library = [], onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(saveCertification);
  const [form, setForm] = useState({
    code: certification?.code || library[0]?.code || "",
    name: certification?.name || library[0]?.name || "",
    issuer: certification?.issuer || "",
    issuedDate: certification?.issued_date || "",
    expiryDate: certification?.expiry_date || "",
    notes: certification?.notes || "",
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          id: certification?.id,
          staffId,
          code: form.code,
          name: form.name,
          issuer: form.issuer || undefined,
          issuedDate: form.issuedDate || undefined,
          expiryDate: form.expiryDate || undefined,
          notes: form.notes || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Certification recorded");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{certification ? "Update certification" : "Add certification"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Certification">
            <SelectField
              className={inputClass}
              value={form.code}
              onChange={(e) => {
                const picked = library.find((c) => c.code === e.target.value);
                set("code", e.target.value);
                if (picked) set("name", picked.name);
              }}
            >
              {library.map((c) => (
                <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
              ))}
              <option value="OTHER">Other</option>
            </SelectField>
          </Field>
          {form.code === "OTHER" && (
            <div className="grid grid-cols-[100px_1fr] gap-2">
              <Field label="Code">
                <input className={inputClass} value={form.code} onChange={(e) => set("code", e.target.value.toUpperCase())} maxLength={24} />
              </Field>
              <Field label="Name">
                <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
              </Field>
            </div>
          )}
          <Field label="Issued by">
            <input className={inputClass} value={form.issuer} onChange={(e) => set("issuer", e.target.value)} maxLength={120} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Issued">
              <input type="date" className={inputClass} value={form.issuedDate} onChange={(e) => set("issuedDate", e.target.value)} />
            </Field>
            <Field label="Expires">
              <input type="date" className={inputClass} value={form.expiryDate} onChange={(e) => set("expiryDate", e.target.value)} />
            </Field>
          </div>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || !form.code || !form.name}>
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}