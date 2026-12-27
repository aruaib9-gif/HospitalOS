import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { checkIn } from "@/lib/hospital/appointments";
import { startDirectVisit } from "@/lib/hospital/flowBoard";
import { TEMPLATE_LIBRARY } from "@/lib/hospital/flowCore";
import TicketSlip from "@/components/flow/TicketSlip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PatientPicker from "@/components/patient/PatientPicker";
import SelectField from "@/components/ui/select-field";

const newRef = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ref-${Math.random().toString(36).slice(2)}`;

export default function WalkInDialog({ clinics, trigger }) {
  const [open, setOpen] = useState(false);
  const [patient, setPatient] = useState(null);
  const [clinicId, setClinicId] = useState("");
  const [clientRef, setClientRef] = useState(newRef);
  const [issued, setIssued] = useState(null);
  const queryClient = useQueryClient();
  const [visitType, setVisitType] = useState("");
  const register = useAction(checkIn);
  const direct = useAction(startDirectVisit);
  const template = TEMPLATE_LIBRARY.find((t) => t.key === visitType);
  const needsClinic = template?.needs_clinic !== false;

  const mutation = useMutation({
    mutationFn: async (payload) => {
      if (needsClinic) return register({ data: { ...payload, templateKey: visitType || undefined } });
      const visit = await direct({ data: { patientId: payload.patientId, templateKey: visitType } });
      return { ...visit, ticket: { ticket_number: visit.ticket_number, clinic_name: template.name } };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "flow"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "queue"] });
      setIssued(result);
      toast.success(
        result.existing
          ? `Already in the queue: ${result.ticket.ticket_number}`
          : `${result.ticket.ticket_number} issued`,
      );
    },
  });

  const submit = (event) => {
    event.preventDefault();
    if (!patient) return toast.error("Choose the patient first.");
    if (needsClinic && !clinicId) return toast.error("Choose a clinic.");
    mutation.mutate({ patientId: patient.id, clinicId, clientRef });
  };

  const reset = () => {
    setPatient(null);
    setClinicId("");
    setVisitType("");
    setIssued(null);
    setClientRef(newRef());
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Register a walk-in
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            Opens an outpatient encounter and issues a queue ticket for triage.
          </DialogDescription>
        </DialogHeader>

        {issued ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/40 px-4 py-5 text-center">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                {issued.existing ? "Already in the queue" : "Ticket issued"}
              </p>
              <p className="mt-1 font-heading text-[30px] font-semibold tracking-[-0.02em] tnum">
                {issued.ticket.ticket_number}
              </p>
              <p className="text-[12px] text-muted-foreground">{issued.ticket.clinic_name}</p>
            </div>

            {issued.journey_id && <TicketSlip journeyId={issued.journey_id} />}

            {issued.prepay?.needs_prepayment && (
              <p className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-3 py-2.5 text-[11.5px] leading-relaxed text-[hsl(var(--warning))]">
                No deposit on file for this self-paying patient. Take one at the billing desk — triage
                is not delayed either way.
              </p>
            )}
            {issued.prepay?.payer_type === "hmo" && (
              <p className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {issued.prepay.hmo_name || "HMO"} · authorisation is checked when the invoice is raised.
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={reset}>
                Next patient
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <PatientPicker value={patient} onSelect={setPatient} autoFocus />
            <Field label="Visit type">
              <SelectField className={inputClass} value={visitType} onChange={(e) => setVisitType(e.target.value)}>
                <option value="">Choose for me</option>
                {TEMPLATE_LIBRARY.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            {needsClinic && (
              <Field label="Clinic">
                <SelectField required className={inputClass} value={clinicId} onChange={(e) => setClinicId(e.target.value)}>
                  <option value="">Choose a clinic…</option>
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
            )}

            <ErrorNote error={mutation.error} />

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending || !patient || (needsClinic && !clinicId)}>
                {mutation.isPending ? "Issuing…" : "Issue ticket"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}