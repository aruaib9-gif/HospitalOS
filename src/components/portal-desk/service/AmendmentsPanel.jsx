import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { useAmendments } from "@/lib/portal/useService";

// Corrections the patient asked for. Shown only when there are some.
export default function AmendmentsPanel({ patientId, encounterId }) {
  const { data, error } = useAmendments(patientId, encounterId);
  if (error) return <ErrorNote error={error} />;
  if (!data?.length) return null;
  return (
    <Panel title="Corrections and patient statements" meta={String(data.length)}>
      <ul className="divide-y divide-border">
        {data.map((a) => (
          <li key={a.id} className="space-y-1.5 px-5 py-3.5 text-[12.5px]">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {a.about}
              <StatusPill tone={a.kind === "amendment" ? "success" : "warning"}>{a.kind === "amendment" ? "Amended" : "Patient disagrees"}</StatusPill>
            </p>
            {a.kind === "amendment" ? (
              <>
                <p className="line-clamp-4 whitespace-pre-wrap text-muted-foreground">Original: {a.original}</p>
                <p className="whitespace-pre-wrap">Corrected to: {a.corrected}</p>
              </>
            ) : (
              <p className="whitespace-pre-wrap">
                {a.statement_by} says: {a.statement}
              </p>
            )}
            <p className="text-muted-foreground">
              {a.kind === "amendment" ? "Reason" : "Why it was not changed"}: {a.reason}
            </p>
            <p className="text-[12px] text-muted-foreground">
              {a.by}, {formatDateTime(a.at)}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
