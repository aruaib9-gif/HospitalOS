import { useState } from "react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import StatusPill from "@/components/ui-kit/StatusPill";
import { saveExplanation } from "@/lib/portal/releaseRules";
import { usePortalAction } from "@/lib/portal/usePortal";

const FIELDS = [["what", "What the test looks at"], ["high", "If higher than normal"], ["low", "If lower than normal"]];

export default function ExplanationRow({ item }) {
  const [form, setForm] = useState({ what: item.what, high: item.high, low: item.low });
  const save = usePortalAction(saveExplanation, (_result, { approve }) => toast.success(approve ? "Patients can now read this" : "Taken off the portal"));
  const send = (approve) => save.mutate({ key: item.key, approve, ...form });
  return (
    <li className="px-5 py-3 text-[13px]">
      <details>
        <summary className="flex cursor-pointer items-center justify-between gap-3">
          <span className="font-medium">{item.name}</span>
          <StatusPill tone={item.approved ? "success" : "neutral"}>{item.approved ? `Approved by ${item.by}` : item.what ? "Draft to check" : "Nothing written"}</StatusPill>
        </summary>
        <div className="mt-3 space-y-3">
          {FIELDS.filter(([key]) => key === "what" || item.source === "lab").map(([key, label]) => (
            <Field key={key} label={label}>
              <textarea rows={2} maxLength={400} className={inputClass} value={form[key]} onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))} />
            </Field>
          ))}
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <Button disabled={save.isPending || form.what.trim().length < 10} onClick={() => send(true)}>
              Approve for patients
            </Button>
            {item.approved && (
              <Button variant="outline" disabled={save.isPending} onClick={() => send(false)}>
                Take off the portal
              </Button>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}
