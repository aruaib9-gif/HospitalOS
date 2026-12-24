import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveSchedule } from "@/lib/hospital/clinics";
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

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function ScheduleDialog({ clinics, clinicians, defaultClinicId, trigger }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    clinicId: defaultClinicId || clinics[0]?.id || "",
    clinicianId: "",
    weekday: new Date().getDay(),
    startTime: "09:00",
    endTime: "13:00",
    slotMinutes: 20,
    capacity: 12,
  });
  const queryClient = useQueryClient();
  const save = useAction(saveSchedule);

  const mutation = useMutation({
    mutationFn: (payload) => save({ data: payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "clinics"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "sessions"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
      toast.success("Session added");
      setOpen(false);
    },
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = (event) => {
    event.preventDefault();
    const clinician = clinicians.find((c) => c.user_id === form.clinicianId);
    if (!form.clinicId) return toast.error("Choose a clinic.");
    if (!clinician) return toast.error("Choose a clinician.");
    mutation.mutate({
      clinicId: form.clinicId,
      clinicianId: clinician.user_id,
      clinicianName: clinician.name,
      weekday: Number(form.weekday),
      startTime: form.startTime,
      endTime: form.endTime,
      slotMinutes: Number(form.slotMinutes) || 20,
      capacity: Number(form.capacity) || 12,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Add a consulting session
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            Sessions create the bookable slots. Capacity is the number of patients per session.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Clinic">
              <SelectField required className={inputClass} value={form.clinicId} onChange={set("clinicId")}>
                <option value="">Choose…</option>
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Clinician">
              <SelectField
                required
                className={inputClass}
                value={form.clinicianId}
                onChange={set("clinicianId")}
              >
                <option value="">Choose…</option>
                {clinicians.map((c) => (
                  <option key={c.user_id} value={c.user_id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Day">
              <SelectField className={inputClass} value={form.weekday} onChange={set("weekday")}>
                {WEEKDAYS.map((label, index) => (
                  <option key={label} value={index}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="From">
              <input type="time" required className={inputClass} value={form.startTime} onChange={set("startTime")} />
            </Field>
            <Field label="To">
              <input type="time" required className={inputClass} value={form.endTime} onChange={set("endTime")} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Slot length (minutes)">
              <input
                type="number"
                min="5"
                max="120"
                className={inputClass}
                value={form.slotMinutes}
                onChange={set("slotMinutes")}
              />
            </Field>
            <Field label="Capacity per session">
              <input
                type="number"
                min="1"
                max="200"
                className={inputClass}
                value={form.capacity}
                onChange={set("capacity")}
              />
            </Field>
          </div>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Adding…" : "Add session"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}