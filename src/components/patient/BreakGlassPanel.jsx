import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { ShieldAlert } from "lucide-react";
import { grantBreakGlass } from "@/lib/hospital/patients";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function BreakGlassPanel({ patientId, onGranted }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const queryClient = useQueryClient();
  const grant = useAction(grantBreakGlass);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await grant({ data: { patientId, reason } });
      await queryClient.invalidateQueries({ queryKey: ["hos", "patient", patientId] });
      onGranted?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[560px] px-5 py-16">
      <ShieldAlert className="h-6 w-6 text-[hsl(var(--critical))]" strokeWidth={1.6} />
      <h1 className="mt-4 font-heading text-[22px] font-semibold tracking-[-0.02em]">
        Restricted record
      </h1>
      <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
        This chart carries a patient-level restriction. Break-glass access opens it for 60 minutes,
        records your stated reason and alerts the privacy officer. Use it only where care cannot
        proceed otherwise.
      </p>
      <form onSubmit={submit} className="mt-5 space-y-3">
        <Field label="Reason for access">
          <textarea
            required
            minLength={10}
            rows={3}
            className={inputClass}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. patient brought in unconscious to the emergency unit"
          />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" variant="danger" disabled={busy || reason.trim().length < 10}>
          {busy ? "Requesting…" : "Break the glass"}
        </Button>
      </form>
    </div>
  );
}