import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { decideMyCorrection } from "@/lib/portal/correctionDesk";
import { longDay } from "@/lib/portal/dates";
import { usePortalAction } from "@/lib/portal/usePortal";
import { useCorrectionRecords } from "@/lib/portal/useService";
import SelectField from "@/components/ui/select-field";

export default function CorrectionRow({ item }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ record: "", original: "", corrected: "", reason: "" });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const records = useCorrectionRecords(item.id, { enabled: open });
  const decide = usePortalAction(decideMyCorrection, (result, { accept }) => toast.success(accept ? "Amendment added" : "Refused. Their statement is on the record"));
  const chosen = records.data?.find((r) => r.key === form.record);
  const send = (accept) => decide.mutate({ requestId: item.id, accept, ...form });
  const reasoned = form.reason.trim().length >= 10;

  return (
    <li className="space-y-3 px-5 py-4 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.about}</p>
          <p className="text-muted-foreground">
            From {item.who}, {item.mrn}. {item.reference}. Due {longDay(item.due_on)}
          </p>
        </div>
        <Link href={`/patients/${item.patient_id}`} className="font-medium text-primary underline">
          Open record
        </Link>
      </div>
      <p className="whitespace-pre-wrap break-words">{item.text}</p>
      {!open && (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Decide
        </Button>
      )}
      {open && (
        <div className="space-y-3">
          <ErrorNote error={records.error} />
          <Field label="Which entry is it about?">
            <SelectField className={inputClass} value={form.record} onChange={set("record")} disabled={!records.data}>
              <option value="">Something else, or something missing</option>
              {records.data?.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </SelectField>
          </Field>
          {chosen ? (
            <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted px-3 py-2">{chosen.original}</p>
          ) : (
            <Field label="What the record says now">
              <input className={inputClass} maxLength={2000} placeholder="Or: not recorded" value={form.original} onChange={set("original")} />
            </Field>
          )}
          <Field label="What it should say" hint="The original stays. This is shown beside it.">
            <textarea rows={3} maxLength={4000} className={inputClass} value={form.corrected} onChange={set("corrected")} />
          </Field>
          {form.record.startsWith("allergy:") && <p>This does not change allergy warnings. Update the allergy list as well.</p>}
          <Field label="Reason" hint="The patient reads this.">
            <textarea rows={2} maxLength={2000} className={inputClass} value={form.reason} onChange={set("reason")} />
          </Field>
          <ErrorNote error={decide.error} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={decide.isPending || !reasoned || form.corrected.trim().length < 2} onClick={() => send(true)}>
              Agree and add amendment
            </Button>
            <Button variant="outline" disabled={decide.isPending || !reasoned} onClick={() => send(false)}>
              Refuse and attach their statement
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
