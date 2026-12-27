import { useState } from "react";
import ReasonDialog from "@/components/flow/ReasonDialog";
import Button from "@/components/ui-kit/Button";
import Panel from "@/components/ui-kit/Panel";
import { setPortalStatus } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";

const DIALOGS = {
  suspended: ["Suspend portal access", "The patient is signed out and cannot open this record. People they help here are paused too.", "Suspend"],
  active: ["Lift the suspension", "The patient can sign in again.", "Lift suspension"],
  deceased: ["Record that the patient has died", "This changes the patient's record, ends their sign-in and ends every carer's access. The hospital record is kept.", "Record death"],
};

export default function StatusCard({ patient, desk }) {
  const [next, setNext] = useState(null);
  const change = usePortalAction(setPortalStatus, () => setNext(null));
  if (!desk.canManage || desk.deceased) return null;
  const [title, description, confirm] = DIALOGS[next] || [];

  return (
    <Panel title="Change access" bodyClassName="flex flex-wrap gap-2 p-5">
      {desk.link?.status === "active" && (
        <Button variant="outline" onClick={() => setNext("suspended")}>
          Suspend access
        </Button>
      )}
      {desk.link?.status === "suspended" && (
        <Button variant="outline" onClick={() => setNext("active")}>
          Lift suspension
        </Button>
      )}
      <Button variant="ghost" onClick={() => setNext("deceased")}>
        Patient has died
      </Button>
      {next && (
        <ReasonDialog title={title} description={description} confirm={confirm} action={change} onSubmit={({ reason }) => change.mutate({ patientId: patient.id, status: next, reason })} onClose={() => setNext(null)} />
      )}
    </Panel>
  );
}
