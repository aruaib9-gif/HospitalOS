import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import ReasonDialog from "@/components/flow/ReasonDialog";
import TicketSlip from "@/components/flow/TicketSlip";
import { addProcedure, markLeft, setPriorityFlags } from "@/lib/hospital/flowBoard";
import { PRIORITY_GROUPS } from "@/lib/hospital/flowCore";
import { useFlowAction } from "@/lib/hospital/flowQueries";

export default function JourneyDialog({ row, onClose }) {
  const [leaving, setLeaving] = useState(false);
  const flags = useFlowAction(setPriorityFlags);
  const procedure = useFlowAction(addProcedure, { onSuccess: onClose });
  const left = useFlowAction(markLeft, { onSuccess: onClose });

  if (leaving) {
    return (
      <ReasonDialog
        title={`${row.ticket_number} has left`}
        description="Ends the visit and removes the patient from every queue."
        confirm="End the visit"
        action={left}
        onClose={() => setLeaving(false)}
        onSubmit={({ reason }) => left.mutate({ journeyId: row.id, reason })}
      />
    );
  }
  const toggle = (key) =>
    flags.mutate({ journeyId: row.id, flags: row.priority_flags.includes(key) ? row.priority_flags.filter((f) => f !== key) : [...row.priority_flags, key] });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{row.ticket_number}</DialogTitle>
          <DialogDescription>
            {row.name} · {row.mrn}
          </DialogDescription>
        </DialogHeader>
        <TicketSlip journeyId={row.id} />
        <fieldset disabled={flags.isPending} className="space-y-2">
          <legend className="mb-1 text-[13px] font-medium">Priority group</legend>
          {["pregnant", "disability", "staff"].map((key) => (
            <label key={key} className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={row.priority_flags.includes(key)} onChange={() => toggle(key)} />
              {PRIORITY_GROUPS[key].label}
            </label>
          ))}
        </fieldset>
        <ErrorNote error={flags.error || procedure.error} />
        <div className="flex justify-between gap-2">
          <Button variant="outline" disabled={procedure.isPending} onClick={() => procedure.mutate({ journeyId: row.id })}>
            Add a procedure
          </Button>
          <Button variant="ghost" onClick={() => setLeaving(true)}>
            Patient has left
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
