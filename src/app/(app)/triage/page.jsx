"use client";

import { useState } from "react";
import { Stethoscope } from "lucide-react";
import { useTriageWorklist } from "@/lib/hospital/queries";
import { formatTime, waitLabel } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import TriageForm from "@/components/queue/TriageForm";


const URGENCY_TONE = { red: "danger", orange: "warning", yellow: "warning", green: "success", blue: "neutral" };

function TriagePage() {
  const { data, isLoading, error } = useTriageWorklist();
  const [selectedId, setSelectedId] = useState(null);

  const waiting = data?.waiting || [];
  const triaged = data?.triaged || [];
  const active = waiting.find((t) => t.id === selectedId) || waiting[0] || null;

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Outpatient"
        title="Triage"
        description="Vitals and an urgency category decide the order the doctor sees patients — not the order they arrived."
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <Panel title="Waiting for triage" meta={`${waiting.length}`}>
            {isLoading ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
                ))}
              </div>
            ) : waiting.length === 0 ? (
              <Empty title="Queue is clear" hint="Check-ins appear here." icon={Stethoscope} />
            ) : (
              <ul className="divide-y divide-border">
                {waiting.map((ticket) => (
                  <li key={ticket.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(ticket.id)}
                      className={`flex w-full items-center gap-2 px-4 py-3 text-left transition-colors ${
                        active?.id === ticket.id ? "bg-accent" : "hover:bg-muted/60"
                      }`}
                    >
                      <span className="w-[82px] shrink-0 font-mono text-[11.5px] font-medium tnum">
                        {ticket.ticket_number}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium">
                          {ticket.patient_name}
                        </span>
                        <span className="block font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                          {ticket.age ?? "—"} yrs · {ticket.sex} · {waitLabel(ticket.checked_in_at)}
                        </span>
                      </span>
                      {ticket.restricted && (
                        <span className="rounded-full bg-[hsl(var(--critical))]/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-[hsl(var(--critical))]">
                          restricted
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Triaged, waiting for a doctor" meta={`${triaged.length}`}>
            {triaged.length === 0 ? (
              <p className="px-4 py-3 text-[11.5px] text-muted-foreground">Nobody waiting.</p>
            ) : (
              <ul className="divide-y divide-border">
                {triaged.map((ticket) => (
                  <li key={ticket.id} className="flex items-center gap-2 px-4 py-2.5">
                    <span className="w-[82px] shrink-0 font-mono text-[11px] tnum">
                      {ticket.ticket_number}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px]">{ticket.patient_name}</span>
                    <StatusPill tone={URGENCY_TONE[ticket.priority_label] || "neutral"}>
                      {ticket.priority_label}
                    </StatusPill>
                    <span className="w-12 shrink-0 text-right font-mono text-[10px] text-muted-foreground tnum">
                      {formatTime(ticket.triaged_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel
          title={active ? `Triage ${active.ticket_number}` : "Triage"}
          meta={active ? "keyboard-first" : "select a patient"}
        >
          {active ? (
            <div className="p-5">
              <TriageForm
                key={active.id}
                ticket={active}
                onSaved={() => setSelectedId(null)}
              />
            </div>
          ) : (
            <Empty
              title="Select a patient from the queue"
              hint="Vitals, chief complaint and urgency are recorded together."
              icon={Stethoscope}
            />
          )}
        </Panel>
      </div>
    </div>
  );
}

export default TriagePage;
