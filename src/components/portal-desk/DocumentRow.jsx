import { useState } from "react";
import { toast } from "sonner";
import DocumentForm from "@/components/portal-desk/DocumentForm";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { DOCUMENT_KINDS } from "@/lib/portal/documentCore";
import { deletePatientDocument, printPatientDocument, revokePatientDocument, sharePatientDocument, signPatientDocument } from "@/lib/portal/documentDesk";
import { savePdf } from "@/lib/portal/saveFile";
import { usePortalAction } from "@/lib/portal/usePortal";

const TONE = { draft: "warning", signed: "success", revoked: "danger" };
const LABEL = { draft: "Draft", signed: "Signed", revoked: "Cancelled" };

export default function DocumentRow({ encounterId, document, canSign }) {
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState(null);
  const sign = usePortalAction(signPatientDocument, () => toast.success("Signed. Share it when you are ready"));
  const share = usePortalAction(sharePatientDocument, (_r, { shared }) => toast.success(shared ? "Shared with the patient" : "No longer shared"));
  const remove = usePortalAction(deletePatientDocument, () => toast.success("Draft deleted"));
  const revoke = usePortalAction(revokePatientDocument, () => {
    setReason(null);
    toast.success("Document cancelled");
  });
  const print = usePortalAction(printPatientDocument, savePdf);
  const busy = [sign, share, remove, revoke, print].some((m) => m.isPending);
  const id = document.id;

  if (editing) return <li className="px-4 py-3"><DocumentForm encounterId={encounterId} document={document} onClose={() => setEditing(false)} /></li>;
  return (
    <li className="space-y-2 px-4 py-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{DOCUMENT_KINDS[document.kind]}</p>
        <StatusPill tone={TONE[document.status]}>{LABEL[document.status]}</StatusPill>
      </div>
      {document.at && <p className="text-muted-foreground">{document.signed_by}, {formatDateTime(document.at)}</p>}
      {document.why && <p>{document.why}</p>}
      <details>
        <summary className="cursor-pointer text-primary underline">Read it</summary>
        <p className="mt-1 whitespace-pre-wrap">{document.body}</p>
      </details>
      {document.status === "signed" && canSign && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={document.shared} disabled={busy} onChange={(e) => share.mutate({ documentId: id, shared: e.target.checked })} />
          Share with patient
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {document.status === "draft" && canSign && <Button size="sm" disabled={busy} onClick={() => sign.mutate({ documentId: id, body: document.body })}>Sign</Button>}
        {document.status === "draft" && <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>}
        {document.status === "draft" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove.mutate({ documentId: id })}>Delete</Button>}
        {document.status === "signed" && <Button size="sm" variant="outline" disabled={busy} onClick={() => print.mutate({ documentId: id })}>Hospital copy</Button>}
        {document.status === "signed" && canSign && reason === null && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReason("")}>Cancel document</Button>}
      </div>
      {reason !== null && (
        <div className="space-y-2">
          <input aria-label="Why is it cancelled?" placeholder="Why is it cancelled?" maxLength={300} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" variant="danger" disabled={busy || reason.trim().length < 5} onClick={() => revoke.mutate({ documentId: id, reason })}>Cancel it</Button>
            <Button size="sm" variant="ghost" onClick={() => setReason(null)}>Keep it</Button>
          </div>
        </div>
      )}
      <ErrorNote error={sign.error || share.error || remove.error || revoke.error || print.error} />
    </li>
  );
}
