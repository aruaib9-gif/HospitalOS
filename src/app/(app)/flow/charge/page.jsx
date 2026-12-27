"use client";

import { useState } from "react";
import { HeartPulse } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import AlertList from "@/components/flow/AlertList";
import LiveBadge from "@/components/flow/LiveBadge";
import ReasonDialog from "@/components/flow/ReasonDialog";
import { setPriority } from "@/lib/hospital/flowBoard";
import { URGENCY } from "@/lib/hospital/flowCore";
import { useChargeBoard, useFlowAction } from "@/lib/hospital/flowQueries";

const TONE = { 1: "danger", 2: "warning", 3: "warning", 4: "success", 5: "info" };
const LEVELS = Object.entries(URGENCY).map(([id, u]) => ({ id, name: u.label }));

function ChargePage() {
  const { data, isLoading, error, live } = useChargeBoard();
  const [row, setRow] = useState(null);
  const change = useFlowAction(setPriority, { onSuccess: () => setRow(null) });
  const rows = data?.rows || [];

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-5 px-4 py-6 sm:px-6 lg:py-9">
      <PageHeader title="Nurse in charge" description="Most urgent first, then longest over target. Change urgency here when a waiting patient gets worse." actions={<LiveBadge live={live} />} />
      {!data && <ErrorNote error={error} />}
      {data?.idle_rooms.length > 0 && (
        <p className="rounded-lg border border-[hsl(var(--warning))]/40 bg-[hsl(var(--warning))]/10 px-4 py-3 text-[13px]">Free while patients wait: {data.idle_rooms.join(", ")}</p>
      )}
      {data && <AlertList alerts={data.alerts} audience="nurse" />}
      <Panel title="Waiting and in care" meta={`${rows.length}`}>
        {isLoading ? (
          <div className="h-40 animate-pulse bg-muted" />
        ) : !rows.length ? (
          <Empty icon={HeartPulse} title="No patients in the building" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <div className="w-24 shrink-0">
                  <p className="font-mono text-[13px] font-medium tnum">{r.ticket_number}</p>
                  <StatusPill tone={r.triaged ? TONE[r.level] : "neutral"}>{r.triaged ? r.level_label : "Not triaged"}</StatusPill>
                </div>
                <div className="min-w-0 flex-1 basis-52">
                  <p className="truncate text-[13.5px] font-medium">{r.name}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {r.mrn} · {r.now}
                  </p>
                  {r.flags.map((flag) => (
                    <p key={flag} className="text-[12px] font-medium text-[hsl(var(--critical))]">
                      {flag}
                    </p>
                  ))}
                </div>
                {r.waited !== null && (
                  <div className="text-right text-[12.5px] tnum">
                    <p>{r.waited} min waiting</p>
                    <p className={r.over_target > 0 ? "font-medium text-[hsl(var(--critical))]" : "text-muted-foreground"}>{r.over_target > 0 ? `${r.over_target} min over target` : `${-r.over_target} min to target`}</p>
                  </div>
                )}
                <Button variant="outline" size="sm" onClick={() => setRow(r)}>
                  Change urgency
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {row && (
        <ReasonDialog
          title={`Change urgency for ${row.ticket_number}`}
          description="Takes effect at once in every queue. Repeat the observations in Triage as well if the patient is deteriorating."
          confirm="Change urgency"
          choiceLabel="Urgency"
          choices={LEVELS}
          defaultChoice={String(row.level)}
          action={change}
          onClose={() => setRow(null)}
          onSubmit={({ reason, choice }) => change.mutate({ journeyId: row.id, level: Number(choice), reason })}
        />
      )}
    </div>
  );
}

export default ChargePage;
