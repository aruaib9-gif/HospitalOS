import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { FileUp, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { createFileSignedUrl, uploadPrivateFile } from "@/lib/files";
import { registerDocument } from "@/lib/hospital/clinical-record";
import { formatDateTime } from "@/lib/hospital/format";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPTED = ["application/pdf", "image/jpeg", "image/png"];

export default function DocumentPanel({ encounterId, documents }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState("other");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(null);
  const queryClient = useQueryClient();
  const register = useAction(registerDocument);

  const mutation = useMutation({
    mutationFn: (payload) => register({ data: { encounterId, ...payload } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "consult", encounterId] });
      queryClient.invalidateQueries({ queryKey: ["hos", "timeline"] });
      setFile(null);
      setTitle("");
      setError(null);
      toast.success("Document attached");
    },
  });

  const pick = (event) => {
    const selected = event.target.files?.[0];
    setError(null);
    if (!selected) return;
    if (!ACCEPTED.includes(selected.type)) {
      setError(new Error("Only PDF, JPG and PNG files can be attached."));
      return;
    }
    if (selected.size > MAX_BYTES) {
      setError(new Error("That file is larger than 20 MB."));
      return;
    }
    setFile(selected);
    setTitle(selected.name.replace(/\.[^.]+$/, ""));
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { file_uri } = await uploadPrivateFile(file);
      mutation.mutate({
        title: title.trim() || file.name,
        docType,
        fileUri: file_uri,
        fileName: file.name,
        mime: file.type,
        sizeBytes: file.size,
      });
    } catch (uploadError) {
      setError(uploadError);
    } finally {
      setBusy(false);
    }
  };

  const open = async (document) => {
    setOpening(document.id);
    try {
      const { signed_url } = await createFileSignedUrl({
        file_uri: document.file_uri,
      });
      window.open(signed_url, "_blank", "noopener");
    } catch (openError) {
      setError(openError);
    } finally {
      setOpening(null);
    }
  };

  return (
    <div>
      <ul className="divide-y divide-border">
        {documents.length === 0 ? (
          <li className="px-4 py-3 text-[11.5px] text-muted-foreground">
            No documents attached to this visit.
          </li>
        ) : (
          documents.map((document) => (
            <li key={document.id} className="flex items-center gap-2 px-4 py-2">
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium">{document.title}</p>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
                  {String(document.doc_type).replace(/_/g, " ")} ·{" "}
                  {formatDateTime(document.uploaded_at)}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => open(document)}
                disabled={opening === document.id}
              >
                {opening === document.id ? "Opening…" : "Open"}
              </Button>
            </li>
          ))
        )}
      </ul>

      <div className="border-t border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            className="hidden"
            onChange={pick}
          />
          <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()}>
            <FileUp className="h-3.5 w-3.5" strokeWidth={2} />
            {file ? file.name : "Choose PDF or image"}
          </Button>
          <SelectField
            value={docType}
            onChange={(event) => setDocType(event.target.value)}
            className="h-8 rounded-lg border border-input bg-card px-2 text-[11.5px]"
            aria-label="Document type"
          >
            <option value="other">Other</option>
            <option value="referral_letter">Referral letter</option>
            <option value="result_scan">Scanned result</option>
            <option value="consent">Consent</option>
            <option value="identity">Identity document</option>
            <option value="correspondence">Correspondence</option>
          </SelectField>
        </div>

        {file && (
          <div className="mt-2 space-y-2">
            <Field label="Title">
              <input
                className={inputClass}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Button
              size="sm"
              onClick={submit}
              disabled={busy || mutation.isPending}
            >
              {busy || mutation.isPending ? "Attaching…" : "Attach to record"}
            </Button>
          </div>
        )}

        <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
          Files are stored privately (no public link; access follows the record's permissions). Max
          20 MB. The prototype does not scan attachments for malware — production adds an
          object-storage scanner before the file is accepted.
        </p>
        <div className="mt-2">
          <ErrorNote error={error || mutation.error} />
        </div>
      </div>
    </div>
  );
}