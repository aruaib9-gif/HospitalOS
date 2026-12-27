import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { uploadPrivateFile } from "@/lib/files";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "@/lib/portal/documentCore";
import { sendDocument } from "@/lib/portal/portalDocuments";

export default function SendDocument({ person }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const send = useAction(sendDocument);
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: async () => {
      if (!UPLOAD_TYPES.includes(file.type)) throw new Error("Only PDF, JPG and PNG files can be sent.");
      if (file.size > MAX_UPLOAD_BYTES) throw new Error("That file is larger than 10 MB.");
      const { file_uri: fileUri } = await uploadPrivateFile(file);
      return send({ data: { patientId: person.id, fileUri, title } });
    },
    onSuccess: () => {
      setFile(null);
      setTitle("");
      queryClient.invalidateQueries({ queryKey: ["portal", "documents"] });
    },
  });

  return (
    <section className="space-y-3">
      <h2 className="text-[18px] font-semibold">Send us a document</h2>
      <p className="text-[15px] text-muted-foreground">Results or records from another hospital. PDF, JPG or PNG, up to 10 MB. Staff check it before it joins your record.</p>
      <label className="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-border bg-card px-4 py-3 text-center text-[16px] font-medium focus-within:ring-2 focus-within:ring-ring">
        <span className="break-all">{file ? file.name : "Choose a file or take a photo"}</span>
        <input
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          className="sr-only"
          onChange={(event) => {
            upload.reset();
            setFile(event.target.files?.[0] || null);
            event.target.value = "";
          }}
        />
      </label>
      {file && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            upload.mutate();
          }}
        >
          <TextField label="What is it?" required minLength={2} placeholder="Blood test from another hospital" value={title} onChange={(event) => setTitle(event.target.value)} />
          <Button type="submit" className="h-12 px-5 text-[16px]" disabled={upload.isPending}>
            {upload.isPending ? "Sending" : "Send"}
          </Button>
        </form>
      )}
      <PortalError error={upload.error} />
    </section>
  );
}
