import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { whenText } from "@/lib/hospital/bookingCore";
import { cancelOnline } from "@/lib/portal/portalBooking";
import { usePortalAction } from "@/lib/portal/usePortal";

// Asks once more, and shows the late policy before a late cancellation.
export default function CancelBox({ person, appointment, policy, hours, onClose }) {
  const cancel = usePortalAction(cancelOnline, onClose);
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-muted p-3">
      <p className="text-[16px] font-medium">
        Cancel {person.relation === "self" ? "your" : `${person.name}'s`} appointment on {whenText(appointment.at)}?
      </p>
      {appointment.late && (
        <p className="text-[15px]">
          It is less than {hours} hours away. {policy}
        </p>
      )}
      <PortalError error={cancel.error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" className="h-11 px-4 text-[15px]" disabled={cancel.isPending} onClick={() => cancel.mutate({ patientId: person.id, appointmentId: appointment.id, acceptPolicy: appointment.late })}>
          {appointment.late ? "I understand, cancel it" : "Yes, cancel it"}
        </Button>
        <Button variant="outline" className="h-11 px-4 text-[15px]" onClick={onClose}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
