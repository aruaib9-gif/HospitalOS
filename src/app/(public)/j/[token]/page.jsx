"use client";

// The patient's visit page. Opened from the printed ticket, without signing in.
import { useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PatientTimeline from "@/components/flow/PatientTimeline";
import useLiveView from "@/components/flow/useLiveView";
import { unlockChime } from "@/lib/chime";
import { getTicketPage, setSteppedOut } from "@/lib/hospital/flowPublic";
import { patientPoll } from "@/lib/hospital/flowQueries";
import { cn } from "@/lib/utils";

const ticketPoll = patientPoll(8_000);

function TicketPage() {
  const { token } = useParams();
  const load = useAction(getTicketPage);
  const stepOut = useAction(setSteppedOut);
  const [sound, setSound] = useState(false);
  const query = useQuery({ queryKey: ["ticket", token], queryFn: () => load({ data: { token } }), refetchInterval: ticketPoll });
  const { data, refetch } = query;
  const { view, paused } = useLiveView({ view: data?.view, fetchedAt: query.dataUpdatedAt });
  const toggle = useMutation({ mutationFn: (out) => stepOut({ data: { token, out } }), onSuccess: () => refetch() });
  const called = !!view?.called;

  if (query.isLoading) return <div className="mx-auto mt-10 h-64 max-w-md animate-pulse rounded-2xl bg-muted" />;
  if (!data) return <main className="mx-auto max-w-md p-6"><ErrorNote error={query.error} /></main>;
  if (data.expired) {
    return (
      <main className="mx-auto max-w-md px-6 py-20 text-center">
        <h1 className="text-[24px] font-semibold">This ticket has expired</h1>
        <p className="mt-2 text-[16px] text-muted-foreground">Ticket pages work until midnight on the day of the visit. Please ask at the front desk.</p>
      </main>
    );
  }

  const active = view.status === "active";
  return (
    <main className="mx-auto min-h-screen max-w-md px-5 py-8">
      <p className="font-mono text-[17px] font-medium tnum">Ticket {view.ticket_number}</p>
      <section aria-live="polite" className={cn("mt-3 rounded-2xl border p-5", called ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
        <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em]">{view.headline}</h1>
        {view.left && <p className={cn("mt-2 text-[16px]", !called && "text-muted-foreground")}>{view.left.replace(/^a/, "A")} left in your visit</p>}
      </section>
      {paused && active && <p className="mt-3 text-[14px] text-muted-foreground">Updates paused. Check your connection, and listen for your number.</p>}

      <div className="mt-8">
        <PatientTimeline steps={view.steps} />
      </div>

      {active && (
        <section className="mt-8 space-y-3 border-t border-border pt-6">
          <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(!view.stepped_out)} className="w-full rounded-xl border border-border bg-card py-3.5 text-[16px] font-medium disabled:opacity-50">
            {view.stepped_out ? "I'm back" : "I'm stepping out"}
          </button>
          {!sound && (
            <button type="button" onClick={() => unlockChime().then(() => setSound(true))} className="w-full rounded-xl border border-border bg-card py-3.5 text-[16px] font-medium">
              Ring this phone when I am called
            </button>
          )}
          <ErrorNote error={toggle.error} />
          <p className="text-[14px] leading-relaxed text-muted-foreground">
            {view.stepped_out ? "You keep your place in line. " : ""}Keep this page open and your screen on. Your call appears here. Times are estimates and can change.
          </p>
        </section>
      )}
    </main>
  );
}

export default TicketPage;
