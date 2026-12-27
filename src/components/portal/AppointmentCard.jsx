import { useState } from "react";
import Link from "next/link";
import CancelBox from "@/components/portal/CancelBox";
import PortalError from "@/components/portal/PortalError";
import { lagosTime, whenText } from "@/lib/hospital/bookingCore";
import { formatMoney } from "@/lib/hospital/format";
import { downloadCalendar } from "@/lib/portal/calendar";
import { joinWaitlist } from "@/lib/portal/portalBooking";
import { usePortalAction } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const action = "inline-flex h-11 items-center text-[15px] font-medium text-primary underline";

export default function AppointmentCard({ person, appointment: a, rules, waiting }) {
  const [cancelling, setCancelling] = useState(false);
  const wait = usePortalAction(joinWaitlist);
  const payment = a.hold?.kind === "payment";
  const payOnline = rules.pay_online && person.scope !== "appointments";
  const place = [person.facility, a.branch, a.address].filter(Boolean).join(", ");

  return (
    <li className="px-4 py-4">
      <p className="text-[18px] font-semibold">{whenText(a.at)}</p>
      <p>
        {a.clinic}
        {a.with && `, ${a.with}`}
      </p>
      <p className="text-[15px] text-muted-foreground">
        For {person.name}. {place}
      </p>
      {payment && (
        <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-[15px]">
          Not confirmed yet. Pay a deposit of {formatMoney(a.hold.deposit_kobo)} {payOnline ? "here, or" : ""} to the hospital cashier before {lagosTime(a.hold.until)}. We confirm it here when the money is recorded.
        </p>
      )}
      {payment && payOnline && (
        <Link className={action} href={withSearch("/portal/pay", { person: person.id, kind: "deposit", naira: a.hold.deposit_kobo / 100 })}>
          Pay the deposit now
        </Link>
      )}
      <div className="flex flex-wrap gap-x-5">
        {!payment && (
          <button type="button" className={action} onClick={() => downloadCalendar(a, person.facility)}>
            Add to calendar
          </button>
        )}
        <a className={action} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`} target="_blank" rel="noopener noreferrer">
          Directions
        </a>
        {!payment && !a.late && rules.online && (
          <Link className={action} href={withSearch("/portal/book", { person: person.id, move: a.id, clinic: a.clinic_id })}>
            Change time
          </Link>
        )}
        {!payment && rules.online && !waiting && (
          <button type="button" className={action} disabled={wait.isPending} onClick={() => wait.mutate({ patientId: person.id, clinicId: a.clinic_id, replacesId: a.id })}>
            Tell me if an earlier time opens
          </button>
        )}
        <button type="button" className={action} onClick={() => setCancelling(true)}>
          Cancel
        </button>
      </div>
      {a.late && !payment && <p className="text-[14px] text-muted-foreground">To change the time now, call the hospital{a.phone && ` on ${a.phone}`}.</p>}
      <PortalError error={wait.error} />
      {cancelling && <CancelBox person={person} appointment={a} policy={rules.cancel_policy} hours={rules.cancel_hours} onClose={() => setCancelling(false)} />}
    </li>
  );
}
