import { useState } from "react";
import CodeCard from "@/components/portal/CodeCard";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { formatDateTime } from "@/lib/hospital/format";
import { cancelInvite, invitePatient } from "@/lib/portal/portalStaff";
import { usePortalAction } from "@/lib/portal/usePortal";
import SelectField from "@/components/ui/select-field";

export default function InviteCard({ patient, desk }) {
  const [identity, setIdentity] = useState("");
  const invite = usePortalAction(invitePatient);
  const cancel = usePortalAction(cancelInvite, () => invite.reset());
  const { link } = desk;

  return (
    <Panel title="Patient's own account" bodyClassName="space-y-4 p-5">
      {link ? (
        <div className="text-[13px]">
          <p>
            <span className="font-medium">{link.status === "active" ? "Active" : "Suspended"}</span>, {link.email}
          </p>
          <p className="text-muted-foreground">
            Checked by {link.verified_by}, {formatDateTime(link.verified_at)}
          </p>
          {link.reason && <p className="text-muted-foreground">{link.reason}</p>}
        </div>
      ) : (
        <p className="text-[13px] text-muted-foreground">Not activated.</p>
      )}
      {invite.data && <CodeCard result={invite.data} note="The patient also needs their date of birth." />}
      {desk.invite && !invite.data && (
        <p className="text-[13px]">
          A code from {desk.invite.by} works until {formatDateTime(desk.invite.expires_at)}. A new one replaces it.
        </p>
      )}
      {desk.invite && (
        <Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate({ patientId: patient.id, inviteId: desk.invite.id })}>
          Cancel this code
        </Button>
      )}
      {link?.status !== "suspended" && !desk.deceased && !invite.data && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            invite.mutate({ patientId: patient.id, identity });
          }}
        >
          <Field label="How did you check who they are?" hint={link ? "Use this when the patient lost their old sign-in. The old one stops when the new code is used." : undefined}>
            <SelectField required className={inputClass} value={identity} onChange={(e) => setIdentity(e.target.value)}>
              <option value="">Choose</option>
              <option value="photo_id">I saw their photo ID</option>
              <option value="known_patient">I know them, and checked two details</option>
            </SelectField>
          </Field>
          <Button type="submit" disabled={invite.isPending}>
            {link ? "Give a new sign-in code" : "Invite to portal"}
          </Button>
        </form>
      )}
      <ErrorNote error={invite.error || cancel.error} />
    </Panel>
  );
}
