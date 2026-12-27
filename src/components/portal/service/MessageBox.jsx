import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import PortalError from "@/components/portal/PortalError";
import EmergencyNotice from "@/components/portal/service/EmergencyNotice";
import FilePick from "@/components/portal/service/FilePick";
import TextArea from "@/components/portal/service/TextArea";
import Button from "@/components/ui-kit/Button";
import { sendMessage } from "@/lib/portal/portalMessages";
import { MAX_FILES, urgentTerms } from "@/lib/portal/serviceCore";
import { uploadFiles } from "@/lib/portal/uploadFiles";

// Writing and sending, for a new message and for a reply. `extra` is what the
// server needs besides the words; `subject` is checked for urgent words too.
export default function MessageBox({ label, phone, urgentWords, extra, subject = "", onSent, children }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState([]);
  const [accepted, setAccepted] = useState(false);
  const [urgentRead, setUrgentRead] = useState(false);
  const urgent = urgentTerms(`${subject} ${body}`, urgentWords).length > 0;
  const fn = useAction(sendMessage);
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: async () => fn({ data: { ...extra, body, accepted, urgentRead: urgent && urgentRead, files: await uploadFiles(files) } }),
    onSuccess: (result) => {
      setBody("");
      setFiles([]);
      setAccepted(false);
      setUrgentRead(false);
      queryClient.invalidateQueries({ queryKey: ["portal"] });
      onSent?.(result);
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate();
      }}
    >
      {children}
      <TextArea label={label} required minLength={2} maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} />
      <FilePick files={files} max={MAX_FILES} onChange={setFiles} />
      {urgent && <EmergencyNotice phone={phone} read={urgentRead} onRead={setUrgentRead} />}
      <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <input type="checkbox" required className="h-6 w-6 shrink-0 accent-primary" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
        <span>
          I understand. This is not for emergencies. If urgent, call <strong>{phone}</strong> or come to the hospital.
        </span>
      </label>
      <PortalError error={send.error} />
      <Button type="submit" className="h-12 px-6 text-[16px]" disabled={send.isPending || !accepted || (urgent && !urgentRead)}>
        {send.isPending ? "Sending" : "Send message"}
      </Button>
    </form>
  );
}
