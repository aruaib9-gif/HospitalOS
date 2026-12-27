import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import FilePick from "@/components/portal/service/FilePick";
import TextArea from "@/components/portal/service/TextArea";
import Button from "@/components/ui-kit/Button";
import { sendComplaint } from "@/lib/portal/portalFeedback";
import { COMPLAINT_ABOUT } from "@/lib/portal/serviceCore";
import { uploadFiles } from "@/lib/portal/uploadFiles";

export default function ComplaintForm({ person, promise, onSent }) {
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState([]);
  const fn = useAction(sendComplaint);
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: async () => fn({ data: { patientId: person.id, category, description, files: await uploadFiles(files) } }),
    onSuccess: ({ reference }) => {
      queryClient.invalidateQueries({ queryKey: ["portal"] });
      onSent(reference);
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
      <TextField label="What is it about?" required value={category} onChange={(event) => setCategory(event.target.value)} options={[["", "Choose one"], ...Object.entries(COMPLAINT_ABOUT)]} />
      <TextArea label="What happened, where and when?" required minLength={10} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} />
      <FilePick files={files} max={1} onChange={setFiles} />
      <p className="text-[15px] text-muted-foreground">{promise} A complaint never changes the care you get.</p>
      <PortalError error={send.error} />
      <Button type="submit" className="h-12 px-6 text-[16px]" disabled={send.isPending}>
        {send.isPending ? "Sending" : "Send complaint"}
      </Button>
    </form>
  );
}
