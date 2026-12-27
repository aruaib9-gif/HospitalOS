import { useState } from "react";
import { Users } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import Empty from "@/components/ui-kit/Empty";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import ReasonDialog from "@/components/flow/ReasonDialog";
import { pickPatient } from "@/lib/hospital/flowRoom";
import { useFlowAction } from "@/lib/hospital/flowQueries";

export default function NextUp({ rows, waiting, canPick }) {
  const [picked, setPicked] = useState(null);
  const pick = useFlowAction(pickPatient, { onSuccess: () => setPicked(null) });

  return (
    <Panel title="Next in the queue" meta={`${waiting} waiting`}>
      {!rows.length ? (
        <Empty icon={Users} title="Nobody is waiting for this room" />
      ) : (
        <ol className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.step_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="w-20 shrink-0 font-mono text-[13px] font-medium tnum">{row.ticket_number}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px]">{row.name}</p>
                <p className="text-[12px] text-muted-foreground">
                  {row.service} · waited {row.waited} min
                </p>
              </div>
              {row.overdue && <StatusPill tone="danger">Over target</StatusPill>}
              {row.stepped_out && <StatusPill tone="info">Stepped out</StatusPill>}
              {canPick && (
                <Button variant="ghost" size="sm" onClick={() => setPicked(row)}>
                  Call this patient
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
      {picked && (
        <ReasonDialog
          title={`Call ${picked.ticket_number} out of order`}
          description="Patients ahead of them keep their places."
          confirm="Call patient"
          action={pick}
          onClose={() => setPicked(null)}
          onSubmit={({ reason }) => pick.mutate({ stepId: picked.step_id, reason })}
        />
      )}
    </Panel>
  );
}
