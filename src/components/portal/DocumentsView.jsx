import ConfirmIdentity from "@/components/portal/ConfirmIdentity";
import DownloadButton from "@/components/portal/DownloadButton";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import SendDocument from "@/components/portal/SendDocument";
import { formatDateTime } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";
import { downloadDocument } from "@/lib/portal/portalDocuments";
import { useDocuments } from "@/lib/portal/usePortal";

const STATUS = { submitted: "Sent, waiting for staff to check it", accepted: "Checked and added to your record", declined: "Checked, not added" };

export default function DocumentsView({ person }) {
  const { data, error } = useDocuments(person.id);
  if (error) return <PortalError error={error} />;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  return (
    <>
      {data.notes.map((note) => (
        <p key={note} className="rounded-xl bg-muted px-4 py-3 text-[15px]">
          {note}
        </p>
      ))}
      <RecordList
        title="From the hospital"
        empty="No documents have been shared yet. Receipts are under Bills."
        items={data.documents}
        render={(d) => (
          <>
            <p className="text-[17px] font-medium">{d.name}</p>
            {!d.locked && (
              <p className="text-[14px] text-muted-foreground">
                {d.by}, {formatDateTime(d.at)}
              </p>
            )}
            {d.until && <p className="text-[15px]">{d.expired ? "Ended" : "Valid until"} {longDay(d.until)}</p>}
            {data.fresh && !d.locked && <DownloadButton serverFn={downloadDocument} request={{ patientId: person.id, documentId: d.id }} />}
          </>
        )}
      />
      {!data.fresh && data.documents.length > 0 && <ConfirmIdentity>Documents hold private details.</ConfirmIdentity>}
      {data.sent.length > 0 && (
        <RecordList
          title="What you sent"
          items={data.sent}
          render={(s) => (
            <>
              <p>{s.name}</p>
              <p className="text-[14px] text-muted-foreground">
                {STATUS[s.status]}, {formatDateTime(s.at)}
              </p>
              {s.note && <p className="text-[15px]">{s.note}</p>}
            </>
          )}
        />
      )}
      <SendDocument person={person} />
    </>
  );
}
