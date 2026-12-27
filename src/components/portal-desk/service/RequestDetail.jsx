import { toast } from "sonner";
import PersonSelect from "@/components/portal-desk/service/PersonSelect";
import RequestActions from "@/components/portal-desk/service/RequestActions";
import StepList from "@/components/portal-desk/service/StepList";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";
import { updateRequest } from "@/lib/portal/requestDesk";
import { REQUEST_KINDS, REQUEST_STATUS } from "@/lib/portal/serviceCore";
import { usePortalAction } from "@/lib/portal/usePortal";
import { useRequest } from "@/lib/portal/useService";

export default function RequestDetail({ requestId }) {
  const { data: r, error } = useRequest(requestId);
  const update = usePortalAction(updateRequest, () => toast.success("Saved"));
  const send = (fields) => update.mutate({ requestId, ...fields });
  if (error && !r) return <ErrorNote error={error} />;
  if (!r) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">{REQUEST_KINDS[r.kind].label}</h1>
          {r.late && <StatusPill tone="danger">Past the legal date</StatusPill>}
        </div>
        <p className="text-[13px]">
          From {r.who}, {r.mrn}
        </p>
        <p className="text-[13px] text-muted-foreground">
          {r.reference}. {REQUEST_STATUS[r.status]}. Sent {formatDateTime(r.submitted_at)}
          {r.live && r.status !== "ready" && `. Due ${longDay(r.due_on)}`}
        </p>
      </div>
      {(r.details || r.recipient || r.target_label) && (
        <Panel title="What they asked" bodyClassName="space-y-2 p-5 text-[13px]">
          {r.target_label && <p className="font-medium">{r.target_label}</p>}
          {r.recipient && <p className="font-medium">Report for {r.recipient}. The patient agreed to share it with them.</p>}
          <p className="whitespace-pre-wrap break-words leading-relaxed">{r.details}</p>
        </Panel>
      )}
      <ErrorNote error={update.error} />
      <Panel title="Owner" bodyClassName="p-5">
        <PersonSelect label="Handled by" value={r.owner_id} name={r.owner_name} people={r.owners} disabled={update.isPending} onChange={(personId) => send({ step: "owner", personId })} />
      </Panel>
      {r.live && <RequestActions key={r.status} request={r} busy={update.isPending} onSend={send} />}
      <StepList history={r.history} />
    </div>
  );
}
