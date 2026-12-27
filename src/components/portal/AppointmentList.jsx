import Link from "next/link";
import AppointmentCard from "@/components/portal/AppointmentCard";
import OfferCard from "@/components/portal/OfferCard";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import { lagosDate, whenText } from "@/lib/hospital/bookingCore";
import { leaveWaitlist } from "@/lib/portal/portalBooking";
import { useAppointments, usePortalAction } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const PAST = { completed: "Done", arrived: "Attended", cancelled: "Cancelled", no_show: "Missed", booked: "Missed", confirmed: "Missed" };

export default function AppointmentList({ person }) {
  const { data, error } = useAppointments(person.id);
  const leave = usePortalAction(leaveWaitlist);
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  const offers = data.upcoming.filter((a) => a.hold?.kind === "offer");
  const upcoming = data.upcoming.filter((a) => a.hold?.kind !== "offer");

  return (
    <>
      {offers.map((a) => (
        <OfferCard key={a.id} person={person} appointment={a} />
      ))}
      {data.online ? (
        <Link href={withSearch("/portal/book", { person: person.id })} className="flex h-14 items-center justify-center rounded-lg bg-primary text-[17px] font-medium text-primary-foreground">
          Book for {person.relation === "self" ? "me" : person.name}
        </Link>
      ) : (
        <p className="rounded-xl bg-muted px-4 py-3">Online booking is not open yet. Call or visit the hospital to book.</p>
      )}
      {data.follow_ups.map((f) => (
        <p key={f.id} className="rounded-xl bg-muted px-4 py-3">
          {f.with || "Your doctor"} asked to see {person.relation === "self" ? "you" : person.name} again around {lagosDate(f.due)}.
        </p>
      ))}
      <section>
        <h2 className="text-[18px] font-semibold">Coming up</h2>
        {upcoming.length === 0 && <p className="mt-2 text-muted-foreground">No appointments.</p>}
        {upcoming.length > 0 && (
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
            {upcoming.map((a) => (
              <AppointmentCard key={a.id} person={person} appointment={a} rules={data} waiting={data.waiting.some((w) => w.clinic === a.clinic)} />
            ))}
          </ul>
        )}
        {data.directions && <p className="mt-3 text-[15px] text-muted-foreground">{data.directions}</p>}
      </section>
      {data.waiting.length > 0 && (
        <RecordList
          title="Waiting for an earlier time"
          items={data.waiting}
          render={(w) => (
            <div className="flex items-center justify-between gap-3">
              <p>
                {w.clinic}
                {w.with && `, ${w.with}`}
              </p>
              <button type="button" disabled={leave.isPending} onClick={() => leave.mutate({ patientId: person.id, entryId: w.id })} className="h-11 shrink-0 text-[15px] font-medium text-primary underline">
                Leave the list
              </button>
            </div>
          )}
        />
      )}
      <PortalError error={leave.error} />
      <RecordList title="Past" empty="Nothing yet." items={data.past} render={(a) => <p className="flex flex-wrap justify-between gap-x-3"><span>{whenText(a.at)}, {a.clinic}</span><span className="text-muted-foreground">{PAST[a.status]}</span></p>} />
    </>
  );
}
