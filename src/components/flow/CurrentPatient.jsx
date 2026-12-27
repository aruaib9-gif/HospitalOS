import { useState } from "react";
import Link from "next/link";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import ReasonDialog from "@/components/flow/ReasonDialog";
import { completePatient, noShowPatient, recallPatient, startPatient, transferPatient } from "@/lib/hospital/flowRoom";
import { useFlowAction, useNow } from "@/lib/hospital/flowQueries";
import { formatTime } from "@/lib/hospital/format";

const WORK = {
  triage: ["/triage", "Open triage"],
  sample_collection: ["/lab", "Open laboratory"],
  imaging: ["/imaging/worklist", "Open imaging worklist"],
  pharmacy: ["/pharmacy", "Open pharmacy"],
  payment: ["/billing/cashier", "Open cashier"],
};
const URGENCY_TONE = { 1: "danger", 2: "warning", 3: "warning", 4: "success", 5: "info" };
const URGENCY_NAME = { 1: "Red", 2: "Orange", 3: "Yellow", 4: "Green", 5: "Blue" };

const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

export default function CurrentPatient({ current, settings, transferTo }) {
  const [scanned, setScanned] = useState("");
  const [moving, setMoving] = useState(false);
  const start = useFlowAction(startPatient, { onSuccess: () => setScanned("") });
  const recall = useFlowAction(recallPatient);
  const noShow = useFlowAction(noShowPatient);
  const complete = useFlowAction(completePatient);
  const transfer = useFlowAction(transferPatient, { onSuccess: () => setMoving(false) });
  const busy = [start, recall, noShow, complete].some((a) => a.isPending);
  const error = start.error || recall.error || noShow.error || complete.error;

  const called = current.state === "called";
  const elapsed = Math.max(0, useNow(1000) - new Date(called ? current.last_call_at : current.started_at).getTime());
  const left = settings.arrival_minutes * 60_000 - elapsed;
  const work = WORK[current.service_type];

  return (
    <Panel title={called ? "Called" : "With you now"} meta={current.ticket_number} action={<span className="font-mono text-[13px] tnum">{called ? (left > 0 ? `${clock(left)} to arrive` : "Time is up") : clock(elapsed)}</span>}>
      <div className="space-y-4 p-5">
        <div>
          <p className="flex flex-wrap items-center gap-2 font-heading text-[22px] font-semibold tracking-[-0.02em]">
            {current.name}
            {current.urgency && <StatusPill tone={URGENCY_TONE[current.urgency]}>{URGENCY_NAME[current.urgency]}</StatusPill>}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[current.mrn, current.age !== null ? `${current.age} years` : "", current.sex, current.service].filter(Boolean).join(" · ")}
          </p>
          {current.reason && <p className="mt-2 text-[13.5px]">{current.reason}</p>}
        </div>

        {current.done_today.length > 0 && (
          <div>
            <p className="text-[12px] font-medium text-muted-foreground">Done today</p>
            <ul className="mt-1 text-[13px]">
              {current.done_today.map((d, i) => (
                <li key={i}>
                  <span className="mr-2 text-muted-foreground tnum">{formatTime(d.at)}</span>
                  {d.label}
                  {d.by && <span className="text-muted-foreground"> · {d.by}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <ErrorNote error={error} />

        {called ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              start.mutate({ scanned: scanned.trim() });
            }}
          >
            <input className={`${inputClass} w-full sm:w-56`} value={scanned} maxLength={300} onChange={(e) => setScanned(e.target.value)} placeholder="Scan ticket (optional)" aria-label="Scan or type the ticket" />
            <Button type="submit" size="lg" disabled={busy}>
              Arrived, start
            </Button>
            <Button variant="outline" size="lg" disabled={busy || current.recall_count >= settings.max_recalls} onClick={() => recall.mutate()}>
              Recall ({current.recall_count} of {settings.max_recalls})
            </Button>
            <Button variant="outline" size="lg" disabled={busy || left > 0} onClick={() => noShow.mutate()}>
              No show
            </Button>
            {transferTo.length > 0 && (
              <Button variant="ghost" size="lg" onClick={() => setMoving(true)}>
                Transfer
              </Button>
            )}
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" disabled={busy} onClick={() => complete.mutate()}>
              Complete
            </Button>
            {["consultation", "review", "procedure"].includes(current.service_type) && (
              <Link href={`/encounters/${current.encounter_id}`} className="rounded-lg border border-border px-4 py-2 text-[13px] font-medium hover:bg-muted">
                Open the record
              </Link>
            )}
            {work && (
              <Link href={work[0]} className="rounded-lg border border-border px-4 py-2 text-[13px] font-medium hover:bg-muted">
                {work[1]}
              </Link>
            )}
            {transferTo.length > 0 && (
              <Button variant="ghost" size="lg" onClick={() => setMoving(true)}>
                Transfer
              </Button>
            )}
          </div>
        )}
      </div>

      {moving && (
        <ReasonDialog
          title={`Transfer ${current.ticket_number}`}
          description="The patient returns to the queue and is called by the room you choose."
          confirm="Transfer"
          choiceLabel="Room"
          choices={transferTo}
          action={transfer}
          onClose={() => setMoving(false)}
          onSubmit={({ reason, choice }) => transfer.mutate({ stepId: current.step_id, pointId: choice, reason, fromRoom: true })}
        />
      )}
    </Panel>
  );
}
