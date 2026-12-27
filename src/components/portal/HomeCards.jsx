import Link from "next/link";
import OfferCard from "@/components/portal/OfferCard";
import PortalError from "@/components/portal/PortalError";
import { lagosDay, lagosTime, whenText } from "@/lib/hospital/bookingCore";
import { formatDateTime } from "@/lib/hospital/format";
import { managesProfile } from "@/lib/portal/portalCore";
import { useAppointments, usePrivacy, useVisit } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

const card = "block rounded-xl border border-border bg-card px-4 py-4";

// Today's visit, the next appointment, and anything that needs an answer.
export default function HomeCards({ person, notices }) {
  const search = { person: person.id };
  const appointments = useAppointments(person.id);
  const visit = useVisit(person.id, { refetchInterval: 300_000, staleTime: 30_000 });
  const manages = managesProfile(person);
  const privacy = usePrivacy(person.id, { enabled: manages, staleTime: 300_000 });
  const upcoming = appointments.data?.upcoming || [];
  const next = upcoming.find((a) => a.hold?.kind !== "offer");
  const view = visit.data?.view;
  const today = next && lagosDay(next.at) === lagosDay();
  const unread = privacy.data && !(privacy.data.terms && privacy.data.notice);

  return (
    <div className="space-y-3">
      <PortalError error={appointments.error} />
      {upcoming.filter((a) => a.hold?.kind === "offer").map((a) => (
        <OfferCard key={a.id} person={person} appointment={a} />
      ))}
      {view?.status === "active" && (
        <Link href={withSearch("/portal/visit", search)} className="block rounded-xl bg-primary px-4 py-4 text-primary-foreground">
          <span className="block text-[15px]">Today&apos;s visit, ticket {view.ticket_number}</span>
          <span className="block text-[20px] font-semibold leading-snug">{view.headline}</span>
          {view.left && <span className="block text-[15px]">{view.left.replace(/^a/, "A")} left</span>}
        </Link>
      )}
      {appointments.isLoading && <div className="h-24 animate-pulse rounded-xl bg-muted" />}
      {next && (
        <Link href={withSearch(today ? "/portal/visit" : "/portal/appointments", search)} className={card}>
          <span className="block text-[15px] text-muted-foreground">{next.hold ? "Waiting for your deposit" : "Next appointment"}</span>
          <span className="block text-[18px] font-semibold">{today ? `Today, ${lagosTime(next.at)}` : whenText(next.at)}</span>
          <span className="block">{next.clinic}</span>
          {today && !next.hold && <span className="mt-1 block font-medium text-primary underline">Check in</span>}
        </Link>
      )}
      {appointments.data && !next && (
        <Link href={withSearch("/portal/appointments", search)} className={card}>
          <span className="block text-[17px] font-medium text-primary">{appointments.data.online ? "Book an appointment" : "Appointments"}</span>
          <span className="block text-[15px] text-muted-foreground">Nothing is booked.</span>
        </Link>
      )}
      {person.scope !== "appointments" && (
        <Link href={withSearch("/portal/bills", search)} className={card}>
          <span className="block text-[17px] font-medium text-primary">Bills and payments</span>
          <span className="block text-[15px] text-muted-foreground">What you owe, receipts and deposits.</span>
        </Link>
      )}
      {unread && (
        <Link href={withSearch("/portal/privacy", search)} className={card}>
          <span className="block text-[17px] font-medium text-primary">Read the terms and privacy notice</span>
        </Link>
      )}
      {notices.length > 0 && (
        <section>
          <h2 className="pt-3 text-[18px] font-semibold">Notices</h2>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
            {notices.map((n) => (
              <li key={n.id} className="px-4 py-3">
                <p>{n.text}</p>
                <p className="text-[14px] text-muted-foreground">{formatDateTime(n.at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
