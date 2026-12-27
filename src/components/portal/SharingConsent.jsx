import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import TextField from "@/components/portal/TextField";
import Tick from "@/components/portal/Tick";
import Button from "@/components/ui-kit/Button";
import { CONSENT_TEXTS, SHARE_SCOPES } from "@/lib/portal/consentText";
import { saveConsent } from "@/lib/portal/portalProfile";
import { usePortalAction } from "@/lib/portal/usePortal";

const EMPTY = { recipient: "", scope: [], validTo: "" };

// Permission for one named place, for ticked items, until a date.
export default function SharingConsent({ person, privacy }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const save = usePortalAction(saveConsent, () => {
    setForm(EMPTY);
    setOpen(false);
  });
  const toggle = (key) => setForm((prev) => ({ ...prev, scope: prev.scope.includes(key) ? prev.scope.filter((s) => s !== key) : [...prev.scope, key] }));

  return (
    <section className="space-y-3">
      <RecordList
        title="Sharing with others"
        empty="You have not let us share your information with an employer or another hospital."
        items={privacy.sharing}
        render={(s) => (
          <>
            <p className="font-medium">{s.recipient}</p>
            <p className="text-[15px] text-muted-foreground">
              {s.scope.map((key) => SHARE_SCOPES[key]).join(", ")}, until {s.valid_to}
            </p>
            {privacy.can_edit && (
              <button type="button" disabled={save.isPending} onClick={() => save.mutate({ kind: "stop_sharing", patientId: person.id, consentId: s.id })} className="h-11 text-[15px] font-medium text-primary underline">
                Stop sharing
              </button>
            )}
          </>
        )}
      />
      <PortalError error={save.error} />
      {privacy.can_edit && !open && (
        <Button variant="outline" className="h-12 px-4 text-[16px]" onClick={() => setOpen(true)}>
          Allow sharing with someone
        </Button>
      )}
      {open && (
        <form
          className="space-y-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ kind: "sharing", patientId: person.id, ...form });
          }}
        >
          <p className="text-[15px]">{CONSENT_TEXTS.sharing.paragraphs[0]}</p>
          <TextField label="Name of the hospital or employer" required minLength={3} value={form.recipient} onChange={(e) => setForm((prev) => ({ ...prev, recipient: e.target.value }))} />
          <fieldset>
            <legend className="text-[15px]">What may we share?</legend>
            {Object.entries(SHARE_SCOPES).map(([key, label]) => (
              <Tick key={key} label={label} checked={form.scope.includes(key)} onChange={() => toggle(key)} />
            ))}
          </fieldset>
          <TextField label="Until" type="date" required value={form.validTo} onChange={(e) => setForm((prev) => ({ ...prev, validTo: e.target.value }))} />
          <div className="flex gap-2">
            <Button type="submit" disabled={!form.scope.length || save.isPending} className="h-12 px-5 text-[16px]">
              I allow this
            </Button>
            <Button variant="outline" className="h-12 px-5 text-[16px]" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
