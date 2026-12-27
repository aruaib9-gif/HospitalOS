import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { holdStep, skipStep } from "@/lib/hospital/flowBoard";
import { transferPatient } from "@/lib/hospital/flowRoom";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import SelectField from "@/components/ui/select-field";

const CAN_SKIP = ["sample_collection", "imaging", "pharmacy", "procedure", "hmo_verification", "discharge", "registration"];

export default function StepDialog({ step, ticket, initialRoom, onClose }) {
  const [roomId, setRoomId] = useState(initialRoom || step.rooms[0]?.id || "");
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const move = useFlowAction(transferPatient, { onSuccess: onClose });
  const skip = useFlowAction(skipStep, { onSuccess: onClose });
  const hold = useFlowAction(holdStep, { onSuccess: onClose });
  const busy = move.isPending || skip.isPending || hold.isPending;
  const canSkip = CAN_SKIP.includes(step.service_type) && step.state !== "called";
  const explained = reason.trim().length >= 5;

  const holdUntil = () => {
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
    hold.mutate({ stepId: step.id, until: new Date(`${day}T${until}:00+01:00`).toISOString() });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {ticket}: {step.label}
          </DialogTitle>
          <DialogDescription>{step.reason || (step.rooms.length ? "Move this step to a particular room, or hold it." : "No room is open for this service.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {(step.rooms.length > 0 || canSkip) && (
            <Field label="Reason" hint="Needed to move or skip. At least 5 characters.">
              <input className={inputClass} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
          {step.rooms.length > 0 && (
            <div className="flex items-end gap-2">
              <Field label="Room" className="flex-1">
                <SelectField className={inputClass} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                  {step.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Button disabled={busy || !explained} onClick={() => move.mutate({ stepId: step.id, pointId: roomId, reason: reason.trim() })}>
                Move
              </Button>
            </div>
          )}
          {step.state !== "called" &&
            (step.on_hold ? (
              <Button variant="outline" disabled={busy} onClick={() => hold.mutate({ stepId: step.id, release: true })}>
                Remove the hold
              </Button>
            ) : (
              <div className="flex items-end gap-2">
                <Field label="Fasting until" className="flex-1">
                  <input type="time" className={inputClass} value={until} onChange={(e) => setUntil(e.target.value)} />
                </Field>
                <Button variant="outline" disabled={busy || !until} onClick={holdUntil}>
                  Hold
                </Button>
              </div>
            ))}
          <ErrorNote error={move.error || skip.error || hold.error} />
          {canSkip && (
            <Button variant="ghost" disabled={busy || !explained} onClick={() => skip.mutate({ stepId: step.id, reason: reason.trim() })}>
              Skip this step
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
