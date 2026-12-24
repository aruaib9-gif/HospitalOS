"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { AlertTriangle, BellRing, FileText, ListOrdered } from "lucide-react";
import { toast } from "sonner";
import { callNext, setQueueStatus } from "@/lib/hospital/queue";
import { useDoctorQueue, useMyTasks } from "@/lib/hospital/queries";
import { formatTime } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Stat from "@/components/ui-kit/Stat";
import StatusPill from "@/components/ui-kit/StatusPill";
import DoctorQueueRow from "@/components/queue/DoctorQueueRow";
import SelectField from "@/components/ui/select-field";


function DoctorQueue() {
  const [clinicId, setClinicId] = useState("");
  const { data, isLoading, error } = useDoctorQueue();
  const { data: tasks } = useMyTasks();
  const queryClient = useQueryClient();
  const call = useAction(callNext);
  const setStatus = useAction(setQueueStatus);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "queue"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
  };

  const callMutation = useMutation({
    mutationFn: () => call({ data: { clinicId: clinicId || undefined } }),
    onSuccess: (result) => {
      invalidate();
      if (result.ticket) toast.success(`Called ${result.ticket.ticket_number}`);
      else toast.info("Nobody is waiting.");
    },
  });

  const statusMutation = useMutation({
    mutationFn: (payload) => setStatus({ data: payload }),
    onSuccess: invalidate,
  });

  const rows = data?.rows || [];
  const active = rows.filter((r) => ["waiting_doctor", "called", "in_consultation"].includes(r.status));
  const seen = rows.filter((r) => r.status === "done");
  const busy = callMutation.isPending || statusMutation.isPending;

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Outpatient"
        title="Doctor queue"
        description="Ordered by triage urgency, then by how long the patient has waited. The sickest patient is seen first, not the earliest arrival."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              value={clinicId}
              onChange={(event) => setClinicId(event.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12.5px]"
              aria-label="Filter by clinic"
            >
              <option value="">All my clinics</option>
              {(data?.clinics || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <Button onClick={() => callMutation.mutate()} disabled={busy}>
              <BellRing className="h-3.5 w-3.5" strokeWidth={2} />
              Call next
            </Button>
          </div>
        }
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Waiting" value={data?.waiting ?? 0} hint="Triaged and ready to be seen" tone="warning" />
        <Stat label="Breaches" value={data?.breaches ?? 0} hint={`Waiting over ${data?.breach_minutes ?? 60} minutes`} tone={data?.breaches ? "danger" : "default"} />
        <Stat label="Seen today" value={data?.seen_today ?? 0} hint="Consultations closed" tone="success" />
        <Stat label="In consultation" value={active.filter((r) => r.status === "in_consultation").length} hint="With a clinician now" />
      </div>

      {(error || callMutation.error || statusMutation.error) && (
        <div className="mt-4">
          <ErrorNote error={error || callMutation.error || statusMutation.error} />
        </div>
      )}

      {data?.breaches > 0 && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.06] px-4 py-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--critical))]" strokeWidth={2} />
          <p className="text-[11.5px] leading-relaxed text-[hsl(var(--critical))]">
            {data.breaches} patient{data.breaches === 1 ? " has" : "s have"} waited more than{" "}
            {data.breach_minutes} minutes since triage. Escalate to the charge nurse.
          </p>
        </div>
      )}

      <Panel className="mt-4" title="Queue" meta={`${active.length} active`}>
        {isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : active.length === 0 ? (
          <Empty
            title="Nobody is waiting"
            hint="Patients appear here once triage is saved."
            icon={ListOrdered}
          />
        ) : (
          <ul className="divide-y divide-border">
            {active.map((row) => (
              <DoctorQueueRow
                key={row.id}
                row={row}
                busy={busy}
                onAction={(ticket, status, outcome) =>
                  statusMutation.mutate({ ticketId: ticket.id, status, outcome })
                }
              />
            ))}
          </ul>
        )}
      </Panel>

      {seen.length > 0 && (
        <Panel className="mt-4" title="Closed today" meta={`${seen.length}`}>
          <ul className="divide-y divide-border">
            {seen.map((row) => (
              <li key={row.id} className="flex items-center gap-3 px-5 py-2.5">
                <span className="w-[82px] shrink-0 font-mono text-[11px] tnum">{row.ticket_number}</span>
                <span className="min-w-0 flex-1 truncate text-[12px]">{row.patient_name}</span>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {row.outcome || "completed"}
                </span>
                <span className="w-12 shrink-0 text-right font-mono text-[10px] text-muted-foreground tnum">
                  {formatTime(row.done_at)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {(tasks || []).length > 0 && (
        <Panel className="mt-4" title="My unsigned drafts" meta={`${tasks.length}`}>
          <ul className="divide-y divide-border">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate text-[12.5px]">
                  {task.patient_name}{" "}
                  <span className="font-mono text-[10px] text-muted-foreground">{task.mrn}</span>
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {task.template_name}
                </span>
                <StatusPill tone={task.stale ? "danger" : "warning"}>
                  {task.hours_old}h unsaved-to-sign
                </StatusPill>
                <Link
                  href={`/encounters/${task.encounter_id}`}
                  className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-primary underline"
                >
                  resume
                </Link>
              </li>
            ))}
          </ul>
          <p className="px-5 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
            A draft is not part of the record until it is signed. Anything unsigned for more than 24
            hours is flagged here for its author.
          </p>
        </Panel>
      )}
    </div>
  );
}

export default DoctorQueue;
