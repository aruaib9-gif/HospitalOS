import { useState } from "react";
import PortalError from "@/components/portal/PortalError";
import TextField from "@/components/portal/TextField";
import Choice from "@/components/portal/bills/Choice";
import TextArea from "@/components/portal/service/TextArea";
import Button from "@/components/ui-kit/Button";
import { formatMoney } from "@/lib/hospital/format";
import { sendRequest } from "@/lib/portal/portalRequests";
import { REQUEST_KINDS, TARGETS } from "@/lib/portal/serviceCore";
import { usePortalAction } from "@/lib/portal/usePortal";

const ASK = {
  correction: "What is wrong, and what should it say?",
  restriction: "What should we stop doing with your data, and why?",
  objection: "Which use do you object to, and why?",
  deletion: "What do you want deleted, and why?",
  report: "What is the report for, and what should it cover?",
};

export default function RequestForm({ person, info, onSent }) {
  const [form, setForm] = useState({ kind: "", target: "", targetId: "", text: "", recipient: "", agreed: false });
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const typed = (key) => (event) => set(key)(event.target.value);
  const send = usePortalAction(sendRequest, ({ reference }) => onSent(reference));
  const { kind } = form;
  const list = { visit: info.visits, allergy: info.allergies }[form.target];

  function submit(event) {
    event.preventDefault();
    const base = { patientId: person.id, kind };
    if (kind === "copy") send.mutate(base);
    else if (kind === "correction") send.mutate({ ...base, target: form.target, targetId: list ? form.targetId : "", text: form.text });
    else if (kind === "report") send.mutate({ ...base, recipient: form.recipient, text: form.text, agreed: form.agreed, fee_kobo: info.fee_kobo });
    else send.mutate({ ...base, text: form.text });
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <Choice legend="What do you need?" name="kind" value={kind} options={Object.entries(REQUEST_KINDS).map(([value, { label, hint }]) => ({ value, label, hint }))} onChange={set("kind")} />
      {kind === "correction" && (
        <>
          <TextField label="What should be corrected?" required value={form.target} onChange={(event) => setForm((prev) => ({ ...prev, target: event.target.value, targetId: "" }))} options={[["", "Choose one"], ...Object.entries(TARGETS)]} />
          {list && <TextField label="Which one?" required value={form.targetId} onChange={typed("targetId")} options={[["", list.length ? "Choose one" : "Nothing to choose. Use Something else"], ...list.map((t) => [t.id, t.label])]} />}
        </>
      )}
      {kind === "deletion" && (
        <p className="rounded-xl bg-muted px-4 py-3">
          The hospital must keep medical records for {info.years} years after the last visit, and longer for children. Until then we cannot delete them. We can check if other data about you can go, and you can ask us to limit how your data is used.
        </p>
      )}
      {kind === "report" && <TextField label="Who is the report for?" required minLength={3} maxLength={200} placeholder="Company, insurer, school or embassy" value={form.recipient} onChange={typed("recipient")} />}
      {ASK[kind] && <TextArea label={ASK[kind]} required minLength={10} maxLength={3000} value={form.text} onChange={typed("text")} />}
      {kind === "report" && (
        <>
          <p className="text-[17px] font-medium">{info.fee_kobo > 0 ? `Fee: ${formatMoney(info.fee_kobo)}. The bill is added to your account when you send this.` : "There is no fee."}</p>
          <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <input type="checkbox" required className="h-6 w-6 shrink-0 accent-primary" checked={form.agreed} onChange={(event) => set("agreed")(event.target.checked)} />
            <span>I agree that the hospital may give this report to {form.recipient || "them"}.</span>
          </label>
        </>
      )}
      {kind && kind !== "report" && <p className="text-[15px]">This is free. We answer within {info.days} days.</p>}
      {kind === "report" && <p className="text-[15px]">We answer within {info.days} days.</p>}
      <PortalError error={send.error} />
      <Button type="submit" className="h-12 px-6 text-[16px]" disabled={!kind || send.isPending}>
        {send.isPending ? "Sending" : "Send request"}
      </Button>
    </form>
  );
}
