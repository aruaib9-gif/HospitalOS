import ReleaseForm from "@/components/portal-desk/ReleaseForm";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";
import { useWorkspace } from "@/lib/hospital/queries";
import { useReleaseState } from "@/lib/portal/usePortal";

const STATE = {
  held: () => "The patient cannot see this yet.",
  scheduled: (r) => `Normal result. The patient sees it from ${formatDateTime(r.visible_at)}.`,
  released: (r) => (r.how === "auto" ? `Shown to the patient automatically, ${formatDateTime(r.at)}.` : `${r.how === "discussed" ? "Discussed and shown" : "Released"} by ${r.by}, ${formatDateTime(r.at)}.`),
  collect: () => "Never shown in the portal. The patient is told to collect it in person.",
  withdrawn: () => "Not shown to the patient.",
};

// On the laboratory and imaging result pages, for clinicians.
export default function ReleasePanel({ orderId }) {
  const workspace = useWorkspace();
  const clinician = (workspace.data?.permissions || []).includes("note.sign");
  const { data, error } = useReleaseState(orderId, { enabled: clinician });
  if (!clinician || (!error && !data?.row)) return null;
  return (
    <Panel title="Patient portal" className="no-print" bodyClassName="space-y-3 px-5 py-4 text-[13px]">
      <ErrorNote error={error} />
      {data?.row && <p>{STATE[data.row.status](data.row)}</p>}
      {data?.row?.note && <p className="text-muted-foreground">Note to the patient: {data.row.note}</p>}
      {data?.allowed && <ReleaseForm key={data.row.version} item={data.row} />}
    </Panel>
  );
}
