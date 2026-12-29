import { useState } from "react";
import Link from "next/link";
import PatientTimeline from "@/components/flow/PatientTimeline";
import useLiveView from "@/components/flow/useLiveView";
import CheckInCard from "@/components/portal/CheckInCard";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { unlockChime } from "@/lib/chime";
import { patientPoll } from "@/lib/hospital/flowQueries";
import { lagosTime } from "@/lib/hospital/bookingCore";
import { stepOut } from "@/lib/portal/portalVisit";
import { usePortalAction, useVisit } from "@/lib/portal/usePortal";
import { cn } from "@/lib/utils";
import { withSearch } from "@/lib/href";

const visitPoll = patientPoll(10_000);

export default function LiveVisit({ person }) {
  const [sound, setSound] = useState(false);
  const { data, error, dataUpdatedAt, refetch } = useVisit(person.id, { refetchInterval: visitPoll, networkMode: "always" });
  const { view, at, paused } = useLiveView({ view: data?.view, fetchedAt: dataUpdatedAt });
  const toggle = usePortalAction(stepOut);

  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  if (data.private) return <p className="rounded-xl bg-muted px-4 py-3">Today&apos;s visit is private and is not shown here. Please ask at reception.</p>;

  return (
    <>
      {data.appointments.map((a) => (
        <CheckInCard key={a.id} person={person} appointment={a} directions={data.directions} />
      ))}
      {!view && !data.appointments.length && <p className="text-muted-foreground">No visit today. After you check in, your steps and waiting times appear here.</p>}
      {view && (
        <>
          <section aria-live="polite" className={cn("rounded-xl border p-5", view.called ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
            <p className="text-[15px]">
              {person.name}, ticket {view.ticket_number}
            </p>
            <h2 className="mt-1 text-[24px] font-semibold leading-tight">{view.headline}</h2>
            {view.left && <p className="mt-2 text-[16px]">{view.left.replace(/^a/, "A")} left in {person.relation === "self" ? "your" : "this"} visit</p>}
          </section>
          {paused && (
            <p role="status" className="rounded-xl bg-muted px-4 py-3">
              Updates paused. This is from {lagosTime(at)}. Listen for your number at the hospital.
            </p>
          )}
          {person.scope !== "appointments" && view.steps.some((s) => s.key.startsWith("payment") && !["done", "skipped"].includes(s.state)) && (
            <Link href={withSearch("/portal/bills", { person: person.id })} className="flex h-14 items-center justify-center rounded-lg bg-primary px-5 text-[17px] font-medium text-primary-foreground">
              See the bill and pay
            </Link>
          )}
          <PatientTimeline steps={view.steps} />
          {view.status === "active" && (
            <section className="space-y-3 border-t border-border pt-5">
              <PortalError error={toggle.error} />
              <Button variant="outline" className="h-14 w-full text-[17px]" disabled={toggle.isPending} onClick={() => toggle.mutate({ patientId: person.id, out: !view.stepped_out }, { onSuccess: () => refetch() })}>
                {view.stepped_out ? "I'm back" : "I'm stepping out"}
              </Button>
              {!sound && (
                <Button variant="outline" className="h-14 w-full text-[17px]" onClick={() => unlockChime().then(() => setSound(true))}>
                  Ring this phone when called
                </Button>
              )}
              <p className="text-[15px] text-muted-foreground">{view.stepped_out ? "You keep your place in line. " : ""}Keep this page open. Times are estimates and can change.</p>
            </section>
          )}
        </>
      )}
    </>
  );
}
