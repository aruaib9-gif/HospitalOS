import Link from "next/link";
import { toast } from "sonner";
import InboxMessage from "@/components/portal-desk/service/InboxMessage";
import ReplyForm from "@/components/portal-desk/service/ReplyForm";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { openInboxFile, saveReply } from "@/lib/portal/messageDesk";
import { ageText } from "@/lib/portal/serviceCore";
import { usePortalAction } from "@/lib/portal/usePortal";
import { useInboxConversation } from "@/lib/portal/useService";

export default function InboxConversation({ conversationId }) {
  const { data: c, error } = useInboxConversation(conversationId);
  const openFile = usePortalAction(openInboxFile, ({ url }) => window.open(url, "_blank", "noopener"));
  const save = usePortalAction(saveReply, () => toast.success("Saved to the patient's record"));
  if (error && !c) return <ErrorNote error={error} />;
  if (!c) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">{c.subject}</h1>
          {c.priority && <StatusPill tone="danger">Priority</StatusPill>}
          {c.late && <StatusPill tone="warning">Overdue</StatusPill>}
        </div>
        <p className="text-[13px]">
          {c.patient.name}, {c.patient.mrn}
          {c.patient.age !== null && `, ${c.patient.age} years`}
          {c.can_open_chart && (
            <Link href={`/patients/${c.patient.id}`} className="ml-3 font-medium text-primary underline">
              Open record
            </Link>
          )}
        </p>
        <p className="text-[13px] text-muted-foreground">
          {[c.team, c.category, c.wants && `asked for ${c.wants}`].filter(Boolean).join(", ")}
          {c.waiting && `. Waiting ${ageText(c.since, Date.now())}, reply due ${formatDateTime(c.due_at)}`}
        </p>
      </div>
      {c.carer_note && <p className="rounded-xl border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-4 py-3 text-[13px]">{c.carer_note}</p>}
      {c.priority && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">Marked by a word search, not by a clinician. Read the message and decide for yourself. An unmarked message can also be urgent.</p>}
      <ol className="space-y-3">
        {c.messages.map((m) => (
          <InboxMessage key={m.id} message={m} canSave={c.can_save} busy={openFile.isPending || save.isPending} onOpen={(messageId, index) => openFile.mutate({ conversationId, messageId, index })} onSave={(messageId) => save.mutate({ conversationId, messageId })} />
        ))}
      </ol>
      <ErrorNote error={openFile.error || save.error} />
      <ReplyForm conversation={c} />
    </div>
  );
}
