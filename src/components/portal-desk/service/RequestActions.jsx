import CopyReady from "@/components/portal-desk/service/CopyReady";
import DetailsCorrection from "@/components/portal-desk/service/DetailsCorrection";
import PersonSelect from "@/components/portal-desk/service/PersonSelect";
import ReasonForm from "@/components/portal-desk/service/ReasonForm";
import Button from "@/components/ui-kit/Button";
import Panel from "@/components/ui-kit/Panel";
import { formatMoney } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";

const HELP = {
  restriction: "Limit the use first, for example by marking the record as restricted, then tell the patient what was done.",
  objection: "Stop the use, or explain the legal reason it must continue.",
  report: "Write and sign the report from the patient's visit, under Patient documents. Then say here how it was given.",
};

export default function RequestActions({ request: r, busy, onSend }) {
  const refuse = ["refuse", r.kind === "correction" ? "Refuse and attach their statement" : "Refuse", "outline"];
  const clinical = r.kind === "correction" && r.target !== "details";
  return (
    <>
      {r.status === "received" && (
        <Button variant="outline" disabled={busy} onClick={() => onSend({ step: "start" })}>
          Tell the patient you have started
        </Button>
      )}
      {r.kind === "copy" && r.preview && r.status !== "ready" && (
        <Panel title="Prepare the copy" bodyClassName="p-5">
          <CopyReady preview={r.preview} busy={busy} onReady={onSend} />
        </Panel>
      )}
      {r.kind === "copy" && r.status === "ready" && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">Ready. The patient can download it until {longDay(r.open_until)}.</p>}
      {clinical && (
        <Panel title="Who decides" bodyClassName="space-y-3 p-5 text-[13px]">
          <p>A doctor agrees or refuses. They find it under Patient updates.</p>
          <PersonSelect label="Responsible doctor" value={r.clinician_id} name={r.clinician_name} people={r.clinicians} disabled={busy} onChange={(personId) => onSend({ step: "clinician", personId })} />
        </Panel>
      )}
      {r.fields.length > 0 && (
        <Panel title="Correct it" bodyClassName="p-5">
          <DetailsCorrection fields={r.fields} busy={busy} onSave={onSend} />
        </Panel>
      )}
      {!clinical && r.status !== "ready" && (
        <Panel title={["copy", "correction"].includes(r.kind) ? "Or refuse" : "Decide"} bodyClassName="space-y-3 p-5 text-[13px]">
          {r.kind === "deletion" && (
            <p>
              {r.must_keep
                ? `Clinical records must be kept until ${longDay(r.retain_until)}, and the patient has been told. Refuse with the reason, or say which other data you deleted.`
                : "The keeping period has ended. Delete what you can, then tell the patient exactly what was deleted."}
            </p>
          )}
          {HELP[r.kind] && <p>{HELP[r.kind]}</p>}
          {r.fee_kobo > 0 && (
            <p className="font-medium">
              Fee {formatMoney(r.fee_kobo)}: {r.paid ? "paid" : "not paid yet, so this cannot be finished"}
            </p>
          )}
          <ReasonForm label={["copy", "correction"].includes(r.kind) ? "Reason" : "What you did, or why not"} choices={["copy", "correction"].includes(r.kind) ? [refuse] : [["complete", "Mark as done", "primary"], refuse]} busy={busy} onSend={onSend} />
        </Panel>
      )}
    </>
  );
}
