import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { formatDateTime } from "@/lib/hospital/format";
import { decideRepeat } from "@/lib/portal/repeatDesk";
import { usePortalAction } from "@/lib/portal/usePortal";

export default function RepeatRow({ item }) {
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  const decide = usePortalAction(decideRepeat, (result, { approve }) => result.ok && toast.success(approve ? "Signed and sent to the pharmacy" : "Declined"));
  const warnings = decide.data?.warnings;
  const send = (approve) => decide.mutate({ id: item.id, approve, reason, override });
  return (
    <li className="space-y-3 px-5 py-4 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-medium">{item.drug}</p>
          <p>
            {item.how} Quantity {item.quantity}.
          </p>
          <p className="text-muted-foreground">
            {item.patient}, {item.mrn}. Asked {formatDateTime(item.at)}. Last given {formatDateTime(item.last)} for {item.prescriber}
          </p>
        </div>
        <Link href={`/patients/${item.patient_id}`} className="font-medium text-primary underline">
          Open record
        </Link>
      </div>
      {item.note && <p className="rounded-lg bg-muted px-3 py-2">&quot;{item.note}&quot;</p>}
      <Field label="Message to the patient" hint="Needed if you decline">
        <input className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {warnings && (
        <div className="space-y-2 rounded-lg bg-[hsl(var(--warning))]/10 px-3 py-2">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <Field label="Why it is safe to continue">
            <input className={inputClass} maxLength={300} value={override} onChange={(e) => setOverride(e.target.value)} />
          </Field>
        </div>
      )}
      <ErrorNote error={decide.error} />
      <div className="flex gap-2">
        <Button disabled={decide.isPending || (!!warnings && override.trim().length < 5)} onClick={() => send(true)}>
          Sign repeat
        </Button>
        <Button variant="outline" disabled={decide.isPending || reason.trim().length < 5} onClick={() => send(false)}>
          Decline
        </Button>
      </div>
    </li>
  );
}
