import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { confirmPhoneChange, startPhoneChange } from "@/lib/portal/portalProfile";
import { usePortalAction } from "@/lib/portal/usePortal";

// The new number is saved only when the code sent to it is typed back.
export default function PhoneCard({ person, profile }) {
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const start = usePortalAction(startPhoneChange);
  const confirm = usePortalAction(confirmPhoneChange, () => {
    setEditing(false);
    start.reset();
  });
  const sent = start.data;

  return (
    <section className="space-y-3">
      <h2 className="text-[18px] font-semibold">Phone and email</h2>
      <p>{profile.phone || "No phone number on record."}</p>
      {!profile.phone_online && <p className="text-[15px] text-muted-foreground">To change this number, call or visit reception.</p>}
      {profile.phone_online && profile.can_edit && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="h-11 text-[15px] font-medium text-primary underline">
          Change number
        </button>
      )}
      {editing && (
        <form
          className="space-y-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (sent) confirm.mutate({ patientId: person.id, changeId: sent.changeId, code });
            else start.mutate({ patientId: person.id, phone });
          }}
        >
          <TextField label="New number" type="tel" autoComplete="tel" required disabled={!!sent} value={phone} onChange={(e) => setPhone(e.target.value)} />
          {sent && <TextField label="The 6 numbers we sent to it" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />}
          <PortalError error={start.error || confirm.error} />
          <Button type="submit" className="h-12 px-5 text-[16px]" disabled={start.isPending || confirm.isPending}>
            {sent ? "Save the number" : "Send me a code"}
          </Button>
        </form>
      )}
      {profile.email && (
        <p>
          <span className="break-all">{profile.email}</span>
          <span className="block text-[15px] text-muted-foreground">You sign in with this email. To change it, ask reception for a new code.</span>
        </p>
      )}
    </section>
  );
}
