import { useState } from "react";
import DocumentForm from "@/components/portal-desk/DocumentForm";
import DocumentRow from "@/components/portal-desk/DocumentRow";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { usePatientDocuments } from "@/lib/portal/usePortal";

// Letters and certificates written during this visit for the patient to keep.
export default function PatientDocumentsPanel({ encounterId }) {
  const [writing, setWriting] = useState(false);
  const { data, error } = usePatientDocuments(encounterId);
  return (
    <Panel title="Letters and certificates" meta={data?.items.length ? String(data.items.length) : ""}>
      {error && <div className="p-4"><ErrorNote error={error} /></div>}
      <ul className="divide-y divide-border">
        {(data?.items || []).map((document) => (
          <DocumentRow key={document.id} encounterId={encounterId} document={document} canSign={data.can_sign} />
        ))}
      </ul>
      <div className="border-t border-border px-4 py-3">
        {writing ? (
          <DocumentForm encounterId={encounterId} onClose={() => setWriting(false)} />
        ) : (
          <Button size="sm" variant="outline" onClick={() => setWriting(true)}>
            Write a document
          </Button>
        )}
      </div>
    </Panel>
  );
}
