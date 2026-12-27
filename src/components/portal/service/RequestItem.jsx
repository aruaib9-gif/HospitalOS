import DownloadButton from "@/components/portal/DownloadButton";
import Steps from "@/components/portal/service/Steps";
import { longDay } from "@/lib/portal/dates";
import { downloadCopy } from "@/lib/portal/portalRequests";
import { REQUEST_KINDS, REQUEST_STATUS } from "@/lib/portal/serviceCore";

export default function RequestItem({ person, request: r, fresh }) {
  return (
    <>
      <details>
        <summary className="cursor-pointer py-1">
          <span className="text-[17px] font-medium">{REQUEST_KINDS[r.kind].label}</span>
          {r.about && <span className="block text-[15px]">{r.about}</span>}
          <span className="block text-[15px] text-muted-foreground">
            {REQUEST_STATUS[r.status]}
            {r.due_on && `. We will answer by ${longDay(r.due_on)}`}
          </span>
          <span className="block text-[14px] text-muted-foreground">
            {r.reference}
            {r.by && `, asked by ${r.by}`}
          </span>
        </summary>
        {r.text && <p className="mt-2 whitespace-pre-wrap break-words">{r.text}</p>}
        {r.owner && <p className="mt-2 text-[15px]">Handled by {r.owner}</p>}
        <Steps history={r.history} />
      </details>
      {r.download_until && fresh && (
        <div className="pb-2">
          <DownloadButton serverFn={downloadCopy} request={{ patientId: person.id, requestId: r.id, format: "pdf" }} label="Download to read (PDF)" />
          <DownloadButton serverFn={downloadCopy} request={{ patientId: person.id, requestId: r.id, format: "fhir" }} label="Download for another hospital (FHIR)" />
          <p className="mt-2 text-[14px] text-muted-foreground">Until {longDay(r.download_until)}. Keep it safe: anyone with the file can read it.</p>
        </div>
      )}
    </>
  );
}
