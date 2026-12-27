import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import RecordList from "@/components/portal/RecordList";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { sendSubmission } from "@/lib/portal/portalProfile";
import { usePortalAction } from "@/lib/portal/usePortal";

const STATUS = { submitted: "Submitted, awaiting review", accepted: "Reviewed and accepted", declined: "Reviewed, not added" };
const EMPTY = { kind: "allergy", substance: "", reaction: "", text: "" };

export default function HealthInfo({ person, profile }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const send = usePortalAction(sendSubmission, () => {
    setForm(EMPTY);
    setOpen(false);
  });
  const allergy = form.kind === "allergy";

  return (
    <section className="space-y-4">
      <RecordList title="Allergies on record" empty={profile.no_allergies ? "No known allergies." : "Nothing recorded yet. Tell us if you have any."} items={profile.allergies} render={(a) => <p>{a.name}{a.reaction && <span className="text-muted-foreground">, {a.reaction}</span>}</p>} />
      {profile.sent.length > 0 && (
        <RecordList
          title="What you sent"
          items={profile.sent}
          render={(s) => (
            <>
              <p>{s.text}</p>
              <p className="text-[14px] text-muted-foreground">
                {STATUS[s.status]}, {formatDateTime(s.at)}
              </p>
            </>
          )}
        />
      )}
      {!open && (
        <Button variant="outline" className="h-12 px-4 text-[16px]" onClick={() => setOpen(true)}>
          Tell us about an allergy or other health news
        </Button>
      )}
      {open && (
        <form
          className="space-y-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const { kind, substance, reaction, text } = form;
            send.mutate(allergy ? { kind, patientId: person.id, substance, reaction } : { kind, patientId: person.id, text });
          }}
        >
          <TextField label="What is it about?" value={form.kind} onChange={set("kind")} options={[["allergy", "A new allergy"], ["other_health", "Something else"]]} />
          {allergy && <TextField label="Allergic to" required minLength={2} value={form.substance} onChange={set("substance")} />}
          {allergy && <TextField label="What happens?" maxLength={200} value={form.reaction} onChange={set("reaction")} />}
          {!allergy && (
            <label className="block text-[15px]">
              Tell us
              <textarea required minLength={5} maxLength={600} rows={4} value={form.text} onChange={set("text")} className="mt-1 block w-full rounded-lg border border-input bg-card px-3 py-2 text-[16px]" />
            </label>
          )}
          <p className="text-[15px] text-muted-foreground">A nurse or doctor checks this before it goes on the record. If you feel very ill now, go to the hospital.</p>
          <PortalError error={send.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={send.isPending} className="h-12 px-5 text-[16px]">
              Send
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
