import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { AlertTriangle, CloudOff } from "lucide-react";
import { toast } from "sonner";
import { recordTriage } from "@/lib/hospital/queue";
import { OBSERVATIONS, URGENCY, assessTriage } from "@/lib/hospital/triage";
import { formatTime } from "@/lib/hospital/format";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";

const EMPTY = {
  temperature: "",
  heart_rate: "",
  resp_rate: "",
  spo2: "",
  systolic: "",
  diastolic: "",
  weight: "",
};

const newRef = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ref-${Math.random().toString(36).slice(2)}`;

const URGENCY_STYLE = {
  1: "border-[hsl(var(--critical))] bg-[hsl(var(--critical))] text-white",
  2: "border-[hsl(var(--warning))] bg-[hsl(var(--warning))] text-white",
  3: "border-[hsl(var(--warning))]/60 bg-[hsl(var(--warning))]/20 text-foreground",
  4: "border-[hsl(var(--success))] bg-[hsl(var(--success))]/15 text-foreground",
  5: "border-border bg-muted text-foreground",
};

export default function TriageForm({ ticket, onSaved }) {
  const [values, setValues] = useState(EMPTY);
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [notes, setNotes] = useState("");
  const [chosenLevel, setChosenLevel] = useState(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [capturedAt, setCapturedAt] = useState("");
  const [clientRef, setClientRef] = useState("");
  const [ready, setReady] = useState(false);

  const draftKey = `hos.triage.${ticket.id}`;
  const queryClient = useQueryClient();
  const save = useAction(recordTriage);

  // The draft survives a dropped connection and a closed tab. It is cleared only
  // once the server has stored the assessment.
  useEffect(() => {
    const raw = window.localStorage.getItem(draftKey);
    if (raw) {
      try {
        const draft = JSON.parse(raw);
        setValues({ ...EMPTY, ...(draft.values || {}) });
        setChiefComplaint(draft.chiefComplaint || "");
        setNotes(draft.notes || "");
        setChosenLevel(draft.chosenLevel ?? null);
        setOverrideReason(draft.overrideReason || "");
        setCapturedAt(draft.capturedAt || "");
        setClientRef(draft.clientRef || newRef());
        setReady(true);
        return;
      } catch {
        window.localStorage.removeItem(draftKey);
      }
    }
    setValues(EMPTY);
    setChiefComplaint(ticket.chief_complaint || "");
    setNotes("");
    setChosenLevel(null);
    setOverrideReason("");
    setCapturedAt("");
    setClientRef(newRef());
    setReady(true);
  }, [draftKey, ticket.chief_complaint]);

  useEffect(() => {
    if (!ready || !clientRef) return;
    window.localStorage.setItem(
      draftKey,
      JSON.stringify({ values, chiefComplaint, notes, chosenLevel, overrideReason, capturedAt, clientRef }),
    );
  }, [ready, draftKey, clientRef, values, chiefComplaint, notes, chosenLevel, overrideReason, capturedAt]);

  const assessment = useMemo(
    () => assessTriage({ ageYears: ticket.age, values, chosenLevel, overrideReason }),
    [ticket.age, values, chosenLevel, overrideReason],
  );

  const filled = OBSERVATIONS.filter((spec) => String(values[spec.key] || "").trim() !== "");

  const mutation = useMutation({
    mutationFn: (payload) => save({ data: payload }),
    onSuccess: (result) => {
      window.localStorage.removeItem(draftKey);
      queryClient.invalidateQueries({ queryKey: ["hos", "queue"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
      toast.success(
        `${ticket.ticket_number} triaged — ${result.assessment.urgency_label} (EWS ${result.assessment.early_warning_score})`,
      );
      onSaved?.();
    },
  });

  const setValue = (key, value) => {
    if (!capturedAt && value !== "") setCapturedAt(new Date().toISOString());
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  const submit = (event) => {
    event.preventDefault();
    if (chiefComplaint.trim().length < 3) {
      toast.error("Record the chief complaint.");
      return;
    }
    mutation.mutate({
      ticketId: ticket.id,
      chiefComplaint,
      observations: values,
      chosenLevel: chosenLevel ?? undefined,
      overrideReason,
      notes,
      clientRef,
      capturedAt: capturedAt || undefined,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
            {ticket.patient_name}
          </p>
          <p className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
            {ticket.ticket_number} · {ticket.mrn} · {ticket.age ?? "—"} yrs · {ticket.sex}
          </p>
        </div>
        <div className="text-right">
          {ticket.allergies?.length > 0 && (
            <p className="text-[10.5px] font-medium text-[hsl(var(--critical))]">
              Allergies: {ticket.allergies.join(", ")}
            </p>
          )}
          <p className="font-mono text-[10px] text-muted-foreground">
            arrived {formatTime(ticket.checked_in_at)}
          </p>
        </div>
      </div>

      <Field label="Chief complaint" htmlFor="complaint">
        <input
          id="complaint"
          autoFocus
          required
          enterKeyHint="next"
          className={inputClass}
          value={chiefComplaint}
          onChange={(event) => setChiefComplaint(event.target.value)}
          placeholder="In the patient's own words"
        />
      </Field>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Observations
          </p>
          {capturedAt && (
            <p className="font-mono text-[10px] text-muted-foreground">
              taken {formatTime(capturedAt)}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {OBSERVATIONS.map((spec) => (
            <Field key={spec.key} label={`${spec.display} (${spec.unitLabel})`} htmlFor={spec.key}>
              <input
                id={spec.key}
                type="number"
                inputMode="decimal"
                step={spec.step}
                enterKeyHint="next"
                className={`${inputClass} tnum`}
                value={values[spec.key]}
                onChange={(event) => setValue(spec.key, event.target.value)}
              />
            </Field>
          ))}
        </div>
        <p className="mt-1.5 text-[10.5px] text-muted-foreground">
          Weight is mandatory for a patient under 12 years. Implausible values are refused.
        </p>
      </div>

      <div className="rounded-xl border border-border bg-muted/40 p-3.5">
        <div className="flex items-center justify-between">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Early warning score
          </p>
          <p className="font-heading text-[17px] font-semibold tnum">{assessment.score}</p>
        </div>
        {assessment.inputs.length > 0 ? (
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {assessment.inputs.map((input) => (
              <li key={input.label} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted-foreground">
                  {input.label} {input.value}
                </span>
                <span
                  className={`font-mono tnum ${
                    input.points > 0 ? "text-[hsl(var(--critical))]" : "text-muted-foreground"
                  }`}
                >
                  +{input.points}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[11px] text-muted-foreground">
            Enter vitals to compute the score.
          </p>
        )}
        {assessment.redFlag && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[hsl(var(--critical))]/10 px-2 py-1 text-[11px] font-medium text-[hsl(var(--critical))]">
            <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
            Red flag: {assessment.redFlag.reason}
          </p>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Urgency
          </p>
          <button
            type="button"
            onClick={() => {
              setChosenLevel(null);
              setOverrideReason("");
            }}
            className="text-[10.5px] text-muted-foreground underline"
          >
            use computed ({assessment.computedUrgency.name})
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {URGENCY.map((option) => {
            const active = (chosenLevel ?? assessment.computed) === option.level;
            return (
              <button
                key={option.level}
                type="button"
                onClick={() => setChosenLevel(option.level)}
                className={`rounded-md border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                  active
                    ? URGENCY_STYLE[option.level]
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {option.level} · {option.name}
                {assessment.computed === option.level && (
                  <span className="ml-1 font-mono text-[9px] uppercase">auto</span>
                )}
              </button>
            );
          })}
        </div>
        {chosenLevel && chosenLevel > assessment.computed && (
          <Field
            label="Reason for a lower urgency"
            hint="The vitals suggest a higher urgency. Record why."
            className="mt-2"
          >
            <input
              required
              className={inputClass}
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              placeholder="e.g. values taken after treatment, patient now comfortable"
            />
          </Field>
        )}
      </div>

      <Field label="Nursing note">
        <input
          className={inputClass}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional"
        />
      </Field>

      {filled.length > 0 && assessment.errors.length > 0 && (
        <div className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-3 py-2.5">
          <ul className="space-y-1">
            {assessment.errors.map((error) => (
              <li key={error} className="text-[11.5px] leading-relaxed text-[hsl(var(--warning))]">
                {error}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ErrorNote error={mutation.error} />
      {mutation.error && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CloudOff className="h-3.5 w-3.5" strokeWidth={1.75} />
          The values are still kept on this device. Press save again once the connection is back.
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] text-muted-foreground">
          Saved triage cannot be edited; a re-triage is added as a new assessment.
        </p>
        <Button type="submit" disabled={mutation.isPending || !assessment.ok}>
          {mutation.isPending ? "Saving…" : "Save triage"}
        </Button>
      </div>
    </form>
  );
}