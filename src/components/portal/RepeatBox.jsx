import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { requestRepeat } from "@/lib/portal/portalMedicines";
import { usePortalAction } from "@/lib/portal/usePortal";

const STATUS = { requested: "Repeat requested. Waiting for the doctor", approved: "Repeat approved. The pharmacy is getting it ready", ready: "Ready for collection", declined: "Repeat declined", collected: "Repeat collected" };

export default function RepeatBox({ medicine, person }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const ask = usePortalAction(requestRepeat, () => setOpen(false));
  return (
    <div className="w-full space-y-3">
      {medicine.repeat && (
        <div className="rounded-lg bg-muted px-3 py-2 text-[15px]">
          <p className="font-medium">{STATUS[medicine.repeat.status]}</p>
          <p className="text-muted-foreground">{formatDateTime(medicine.repeat.at)}</p>
          {medicine.repeat.reason && <p>{medicine.repeat.reason}</p>}
        </div>
      )}
      {medicine.can_repeat && !open && (
        <Button className="h-12 px-4 text-[16px]" onClick={() => setOpen(true)}>
          Ask for a repeat
        </Button>
      )}
      {open && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            ask.mutate({ patientId: person.id, orderId: medicine.id, note });
          }}
        >
          <TextField label="Anything the doctor should know? (optional)" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
          <p className="text-[15px] text-muted-foreground">If your illness has changed, or the medicine makes you unwell, see a doctor instead.</p>
          <PortalError error={ask.error} />
          <div className="flex gap-2">
            <Button type="submit" className="h-12 px-4 text-[16px]" disabled={ask.isPending}>
              Send request
            </Button>
            <Button variant="ghost" className="h-12 px-4 text-[16px]" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
