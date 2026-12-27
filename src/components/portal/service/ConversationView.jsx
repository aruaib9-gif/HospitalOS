import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import MessageBox from "@/components/portal/service/MessageBox";
import MessageBubble from "@/components/portal/service/MessageBubble";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { closeConversation, openMyFile } from "@/lib/portal/portalMessages";
import { usePortalAction } from "@/lib/portal/usePortal";
import { useConversation } from "@/lib/portal/useService";

export default function ConversationView({ person, conversationId }) {
  const { data, error } = useConversation(person.id, conversationId);
  const [writing, setWriting] = useState(false);
  const close = usePortalAction(closeConversation);
  const openFile = usePortalAction(openMyFile, ({ url }) => window.location.assign(url));
  const ids = { patientId: person.id, conversationId };
  if (error && !data) return <PortalError error={error} />;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  const open = data.status === "open";

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[20px] font-semibold leading-snug">{data.subject}</h2>
        <p className="text-[15px] text-muted-foreground">
          {data.team}. {data.category}
        </p>
      </div>
      <ol className="space-y-3">
        {data.messages.map((m) => (
          <MessageBubble key={m.id} message={m} mine={m.mine} busy={openFile.isPending} onOpen={(index) => openFile.mutate({ ...ids, messageId: m.id, index })} />
        ))}
      </ol>
      <PortalError error={openFile.error || close.error} />
      {data.late && (
        <p className="rounded-xl bg-muted px-4 py-3">
          <strong>{data.late}.</strong> We have told the team lead. If it cannot wait, call {data.phone}.
        </p>
      )}
      {open && data.due_at && !data.late && <p className="text-[15px] text-muted-foreground">We will reply by {formatDateTime(data.due_at)}.</p>}
      {!open && <p className="rounded-xl bg-muted px-4 py-3">{data.status === "resolved" ? "The hospital marked this as finished." : "This conversation is closed."} You can write again to open it.</p>}
      {writing ? (
        <MessageBox label="Your message" phone={data.phone} urgentWords={data.urgent_words} extra={ids} onSent={() => setWriting(false)} />
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button className="h-12 px-6 text-[16px]" onClick={() => setWriting(true)}>
            Write a message
          </Button>
          {open && (
            <Button variant="outline" className="h-12 px-5 text-[16px]" disabled={close.isPending} onClick={() => close.mutate(ids)}>
              Close conversation
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
