import { useState } from "react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { inputClass } from "@/components/ui-kit/Field";
import { replyMessage, resolveConversation } from "@/lib/portal/messageDesk";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function ReplyForm({ conversation: c }) {
  const [body, setBody] = useState("");
  const [save, setSave] = useState(false);
  const reply = usePortalAction(replyMessage, () => {
    setBody("");
    setSave(false);
    toast.success("Reply sent");
  });
  const resolve = usePortalAction(resolveConversation, () => toast.success("Marked as resolved"));
  const busy = reply.isPending || resolve.isPending;
  if (c.status === "closed") return <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">The patient closed this conversation. It opens again if they write.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        reply.mutate({ conversationId: c.id, body, seen: c.count, save });
      }}
    >
      <textarea aria-label="Your reply" required minLength={2} maxLength={4000} rows={5} placeholder="Write in plain words. The patient reads this in their portal." className={inputClass} value={body} onChange={(event) => setBody(event.target.value)} />
      {c.can_save && (
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={save} onChange={(event) => setSave(event.target.checked)} />
          Save this reply to the patient's record
        </label>
      )}
      <ErrorNote error={reply.error || resolve.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || body.trim().length < 2}>
          Send reply
        </Button>
        {c.status === "open" && (
          <Button variant="outline" disabled={busy} onClick={() => resolve.mutate({ conversationId: c.id, seen: c.count })}>
            {c.waiting ? "Resolve without a reply" : "Mark as resolved"}
          </Button>
        )}
      </div>
    </form>
  );
}
