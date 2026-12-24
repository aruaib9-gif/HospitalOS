import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveImagingRoom } from "@/lib/hospital/imaging";
import { MODALITY_META } from "@/lib/hospital/imagingReference";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

export default function RoomDialog({ room, branches = [], onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(saveImagingRoom);
  const [form, setForm] = useState({
    name: room?.name || "",
    modality: room?.modality || "xray",
    branchId: room?.branch_id || "",
    aeTitle: room?.ae_title || "",
    location: room?.location || "",
    pacsMode: room?.pacs_mode || "none",
    isActive: room ? room.is_active !== false : true,
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          id: room?.id,
          name: form.name,
          modality: form.modality,
          branchId: form.branchId || undefined,
          aeTitle: form.aeTitle || undefined,
          location: form.location || undefined,
          pacsMode: form.pacsMode,
          isActive: form.isActive,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Room saved");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{room ? "Edit room" : "New room"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Name">
            <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Modality">
              <SelectField className={inputClass} value={form.modality} onChange={(e) => set("modality", e.target.value)}>
                {Object.keys(MODALITY_META).map((key) => (
                  <option key={key} value={key}>{MODALITY_META[key].label}</option>
                ))}
              </SelectField>
            </Field>
            <Field label="DICOM AE title">
              <input className={inputClass} value={form.aeTitle} onChange={(e) => set("aeTitle", e.target.value)} maxLength={16} />
            </Field>
          </div>
          {branches.length > 0 && (
            <Field label="Branch">
              <SelectField className={inputClass} value={form.branchId} onChange={(e) => set("branchId", e.target.value)}>
                <option value="">All branches</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </SelectField>
            </Field>
          )}
          <Field label="Location">
            <input className={inputClass} value={form.location} onChange={(e) => set("location", e.target.value)} maxLength={80} />
          </Field>
          <Field label="PACS connection" hint="Orthanc or DICOMweb: the bridge posts studies back to this app.">
            <SelectField className={inputClass} value={form.pacsMode} onChange={(e) => set("pacsMode", e.target.value)}>
              <option value="none">Not connected</option>
              <option value="orthanc">Orthanc</option>
              <option value="dicomweb">DICOMweb (STOW-RS)</option>
              <option value="external_pacs">The facility's existing PACS</option>
            </SelectField>
          </Field>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
            Room in use
          </label>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={!form.name || mutation.isPending}>Save</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}