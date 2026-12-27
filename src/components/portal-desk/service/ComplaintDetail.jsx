import { toast } from "sonner";
import ComplaintAnswer from "@/components/portal-desk/service/ComplaintAnswer";
import IncidentForm from "@/components/portal-desk/service/IncidentForm";
import PersonSelect from "@/components/portal-desk/service/PersonSelect";
import StepList from "@/components/portal-desk/service/StepList";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";
import { openComplaintFile, updateComplaint } from "@/lib/portal/complaintDesk";
import { COMPLAINT_ABOUT, COMPLAINT_STATUS, OUTCOMES } from "@/lib/portal/serviceCore";
import { usePortalAction } from "@/lib/portal/usePortal";
import { useComplaint } from "@/lib/portal/useService";

export default function ComplaintDetail({ complaintId }) {
  const { data: c, error } = useComplaint(complaintId);
  const update = usePortalAction(updateComplaint, () => toast.success("Saved"));
  const openFile = usePortalAction(openComplaintFile, ({ url }) => window.open(url, "_blank", "noopener"));
  const send = (fields) => update.mutate({ complaintId, ...fields });
  if (error && !c) return <ErrorNote error={error} />;
  if (!c) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  const open = ["received", "investigating"].includes(c.status);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">{c.reference}</h1>
        <p className="text-[13px]">
          From {c.who}, {c.mrn}. {COMPLAINT_ABOUT[c.category]}
        </p>
        <p className="text-[13px] text-muted-foreground">
          {COMPLAINT_STATUS[c.status]}. Sent {formatDateTime(c.submitted_at)}
          {open && `. ${c.acknowledged_at ? `Answer by ${formatDateTime(c.due_at)}` : `Acknowledge by ${formatDateTime(c.ack_due_at)}`}`}
        </p>
        {c.acknowledged_at && (
          <p className="text-[13px] text-muted-foreground">
            Acknowledged {formatDateTime(c.acknowledged_at)}
            {c.acknowledged_by_name === "Automatic" ? ", automatically because the time ran out" : ` by ${c.acknowledged_by_name}`}
          </p>
        )}
      </div>
      <Panel title="What happened" bodyClassName="space-y-3 p-5 text-[13px]">
        <p className="whitespace-pre-wrap break-words leading-relaxed">{c.description}</p>
        {c.file && (
          <div>
            <button type="button" className="break-all text-left font-medium text-primary underline" disabled={openFile.isPending} onClick={() => openFile.mutate({ complaintId })}>
              {c.file}
            </button>
            <p className="text-[12px] text-muted-foreground">The file type was checked. The file was not scanned for viruses.</p>
          </div>
        )}
      </Panel>
      <ErrorNote error={update.error || openFile.error} />
      <div className="grid gap-5 md:grid-cols-2">
        <Panel title="Owner" bodyClassName="p-5">
          <PersonSelect label="Handled by" value={c.owner_id} name={c.owner_name} people={c.owners} disabled={update.isPending} onChange={(ownerId) => send({ step: "owner", ownerId })} />
        </Panel>
        <Panel title="Patient safety" bodyClassName="p-5">
          <IncidentForm complaint={c} busy={update.isPending} onSave={send} />
        </Panel>
      </div>
      {c.status === "received" && (
        <Button disabled={update.isPending} onClick={() => send({ step: "acknowledge" })}>
          {c.acknowledged_at ? "Start investigating" : "Acknowledge and start"}
        </Button>
      )}
      {open && (
        <Panel title="Answer" bodyClassName="p-5">
          <ComplaintAnswer busy={update.isPending} onSend={send} />
        </Panel>
      )}
      {!open && (
        <Panel title="Answer sent" bodyClassName="space-y-3 p-5 text-[13px]">
          <p className="whitespace-pre-wrap">{c.response}</p>
          <p className="text-muted-foreground">
            {OUTCOMES[c.outcome]}
            {c.learning && `. ${c.learning}`}
          </p>
          {c.status === "responded" && (
            <Button variant="outline" disabled={update.isPending} onClick={() => send({ step: "close" })}>
              Close complaint
            </Button>
          )}
        </Panel>
      )}
      <StepList history={c.history} />
    </div>
  );
}
