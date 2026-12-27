import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { lagosTime, whenText } from "@/lib/hospital/bookingCore";
import { answerOffer } from "@/lib/portal/portalBooking";
import { usePortalAction } from "@/lib/portal/usePortal";

// A freed slot, held for the first person on the waitlist.
export default function OfferCard({ person, appointment }) {
  const answer = usePortalAction(answerOffer);
  const reply = (accept) => answer.mutate({ patientId: person.id, appointmentId: appointment.id, accept });
  return (
    <section className="space-y-3 rounded-xl border border-primary bg-card p-4">
      <h2 className="text-[18px] font-semibold">An earlier time is free for {person.name}</h2>
      <p>
        {whenText(appointment.at)}, {appointment.clinic}
        {appointment.with && `, ${appointment.with}`}. Held until {lagosTime(appointment.hold.until)}.
      </p>
      <PortalError error={answer.error} />
      <div className="flex gap-2">
        <Button className="h-12 px-5 text-[16px]" disabled={answer.isPending} onClick={() => reply(true)}>
          Take it
        </Button>
        <Button variant="outline" className="h-12 px-5 text-[16px]" disabled={answer.isPending} onClick={() => reply(false)}>
          No, thanks
        </Button>
      </div>
    </section>
  );
}
