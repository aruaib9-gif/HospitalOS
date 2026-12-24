import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { FileText, Upload } from "lucide-react";
import { createFileSignedUrl, uploadPrivateFile } from "@/lib/files";
import { addCredentialDocument } from "@/lib/hospital/credentials";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

export default function DocumentPanel({ staffId, documents = [], canUpload }) {
  const queryClient = useQueryClient();
  const save = useAction(addCredentialDocument);
  const fileRef = useRef(null);
  const [kind, setKind] = useState("licence");
  const [busy, setBusy] = useState(false);

  const mutation = useMutation({
    mutationFn: (payload) => save({ data: payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Document uploaded (stored privately)");
    },
  });

  async function upload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const { file_uri } = await uploadPrivateFile(file);
      await mutation.mutateAsync({
        staffId,
        kind,
        fileUri: file_uri,
        fileName: file.name,
        fileType: file.type,
      });
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      toast.error(err.message || "That upload did not work.");
    } finally {
      setBusy(false);
    }
  }

  async function open(document) {
    try {
      const { signed_url } = await createFileSignedUrl({
        file_uri: document.file_uri,
      });
      window.open(signed_url, "_blank", "noopener");
    } catch (err) {
      toast.error(err.message || "That file could not be opened.");
    }
  }

  return (
    <div className="space-y-3 p-4">
      {canUpload && (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <Field label="Upload certificate or proof">
            <SelectField className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="licence">Licence certificate</option>
              <option value="certificate">Training certificate</option>
              <option value="renewal_proof">Renewal proof of payment</option>
              <option value="identity">Identity document</option>
            </SelectField>
          </Field>
          <div>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={upload} />
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload className="h-3.5 w-3.5" />
              {busy ? "Uploading…" : "Choose file"}
            </Button>
          </div>
        </div>
      )}
      <ErrorNote error={mutation.error} />

      {documents.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">No documents uploaded yet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {documents.map((doc) => (
            <li key={doc.id} className="flex items-center gap-2 px-3 py-2">
              <FileText className="h-3.5 w-3.5 text-muted-foreground" />
              <button type="button" onClick={() => open(doc)} className="text-[12px] font-medium hover:text-primary hover:underline">
                {doc.file_name || doc.kind}
              </button>
              <span className="text-[11px] text-muted-foreground">{doc.kind.replace(/_/g, " ")}</span>
              <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                {doc.scan_status || "pending"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}