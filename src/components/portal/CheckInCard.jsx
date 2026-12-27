import { useEffect, useState } from "react";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { lagosTime } from "@/lib/hospital/bookingCore";
import { readEntranceCode } from "@/lib/portal/entranceCode";
import { checkInOnline } from "@/lib/portal/portalVisit";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function CheckInCard({ person, appointment, directions }) {
  const [code, setCode] = useState("");
  useEffect(() => setCode(readEntranceCode()), []);
  const checkIn = usePortalAction(checkInOnline);
  const { from, to } = appointment.checkin;

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-[20px] font-semibold">
        {person.name}, today at {lagosTime(appointment.at)}
      </h2>
      <p>{appointment.clinic}</p>
      <p className="text-[15px] text-muted-foreground">
        Check in from {lagosTime(from)} to {lagosTime(to)}, when you are at the hospital. {directions}
      </p>
      <PortalError error={checkIn.error} />
      {code ? (
        <Button className="h-14 w-full text-[17px]" disabled={checkIn.isPending} onClick={() => checkIn.mutate({ patientId: person.id, appointmentId: appointment.id, entranceToken: code })}>
          {checkIn.isPending ? "Checking in..." : "I am here, check in"}
        </Button>
      ) : (
        <p className="rounded-lg bg-muted px-3 py-2">When you arrive, scan the code at the entrance with your phone camera. Or go to reception and they check you in.</p>
      )}
    </section>
  );
}
