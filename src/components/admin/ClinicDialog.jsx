import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveClinic } from "@/lib/hospital/clinics";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

export default function ClinicDialog({ clinic, trigger }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: clinic?.name || "",
    code: clinic?.code || "",
    department: clinic?.department || "",
    slotMinutes: clinic?.slot_minutes || 20,
    status: clinic?.status || "active",
  });
  const queryClient = useQueryClient();
  const save = useAction(saveClinic);

  const mutation = useMutation({
    mutationFn: (payload) => save({ data: payload }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "clinics"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
      toast.success(`${saved.name} saved`);
      setOpen(false);
    },
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            {clinic ? "Edit clinic" : "Add a clinic"}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            The queue prefix appears on every ticket, for example GOPD-014.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate({
              id: clinic?.id,
              name: form.name,
              code: form.code,
              department: form.department,
              slotMinutes: Number(form.slotMinutes) || 20,
              status: form.status,
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
            <Field label="Clinic name">
              <input required className={inputClass} value={form.name} onChange={set("name")} placeholder="General outpatient" />
            </Field>
            <Field label="Queue prefix">
              <input
                required
                className={`${inputClass} uppercase`}
                value={form.code}
                onChange={set("code")}
                placeholder="GOPD"
                maxLength={8}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Department">
              <input className={inputClass} value={form.department} onChange={set("department")} />
            </Field>
            <Field label="Default slot (minutes)">
              <input
                type="number"
                min="5"
                max="120"
                className={inputClass}
                value={form.slotMinutes}
                onChange={set("slotMinutes")}
              />
            </Field>
          </div>
          <Field label="Status">
            <SelectField className={inputClass} value={form.status} onChange={set("status")}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectField>
          </Field>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save clinic"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}