import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { scheduleStudy } from "@/lib/hospital/imaging";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { modalityLabel } from "@/lib/hospital/imagingReference";
import SelectField from "@/components/ui/select-field";

export default function ScheduleDialog({ order, rooms = [], onClose }) {
  const queryClient = useQueryClient();
  const submit = useAction(scheduleStudy);
  const matching = rooms.filter((r) => r.modality === order?.modality);
  const [roomId, setRoomId] = useState(matching[0]?.id || "");
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 30 * 60_000);
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });

  const mutation = useMutation({
    mutationFn: () =>
      submit({
        data: {
          orderId: order.id,
          roomId,
          scheduledAt: new Date(when).toISOString(),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Scheduled");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Schedule — {order?.procedure_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {order?.patient_name} · {modalityLabel(order?.modality)}
            {order?.contrast ? " · with contrast" : ""}
          </p>
          {matching.length === 0 ? (
            <p className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.06] px-3 py-2 text-[11.5px]">
              No active {modalityLabel(order?.modality)} room is configured. Add one in the imaging catalogue.
            </p>
          ) : (
            <Field label="Room">
              <SelectField className={inputClass} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                {matching.map((room) => (
                  <option key={room.id} value={room.id}>{room.name}</option>
                ))}
              </SelectField>
            </Field>
          )}
          <Field label="Date and time">
            <input type="datetime-local" className={inputClass} value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={!roomId || mutation.isPending}>
              {mutation.isPending ? "Scheduling…" : "Schedule"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}