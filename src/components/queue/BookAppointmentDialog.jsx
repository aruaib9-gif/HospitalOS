import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { bookAppointment, getSessionSlots } from "@/lib/hospital/appointments";
import { useClinicSessions } from "@/lib/hospital/queries";
import { formatTime } from "@/lib/hospital/format";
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

const todayKey = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

// moving: the booked appointment this one takes the place of.
export default function BookAppointmentDialog({ clinics, trigger, defaultClinicId, moving = null }) {
  const [open, setOpen] = useState(false);
  const [patient, setPatient] = useState(moving ? { id: moving.patient_id } : null);
  const [clinicId, setClinicId] = useState(defaultClinicId || "");
  const [clinicianId, setClinicianId] = useState("");
  const [date, setDate] = useState(todayKey());
  const [slot, setSlot] = useState("");
  const [reason, setReason] = useState("");
  const [overbookReason, setOverbookReason] = useState("");
  const [notice, setNotice] = useState(null);

  const queryClient = useQueryClient();
  const { data: sessionData, isLoading: loadingSessions } = useClinicSessions(clinicId, date);
  const getSlots = useAction(getSessionSlots);
  const book = useAction(bookAppointment);

  const { data: slotData, isLoading: loadingSlots } = useQuery({
    queryKey: ["hos", "slots", clinicId, clinicianId, date],
    queryFn: () => getSlots({ data: { clinicId, clinicianId, date } }),
    enabled: !!clinicId && !!clinicianId && !!date && open,
  });

  const mutation = useMutation({
    mutationFn: (payload) => book({ data: payload }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.invalidateQueries({ queryKey: ["hos", "reception"] });
        queryClient.invalidateQueries({ queryKey: ["hos", "slots"] });
        toast.success(`Booked for ${formatTime(result.appointment.scheduled_at)}`);
        setOpen(false);
        setPatient(null);
        setSlot("");
        setReason("");
        setOverbookReason("");
        setNotice(null);
      } else {
        setNotice(result);
        if (result.nextFree) setSlot("");
      }
    },
  });

  const sessions = sessionData?.sessions || [];
  const slots = slotData?.slots || [];
  const full = slotData && slotData.capacity > 0 && slotData.booked >= slotData.capacity;

  const submit = (event) => {
    event.preventDefault();
    if (!patient) return toast.error("Choose the patient first.");
    if (!clinicianId) return toast.error("Choose a session.");
    if (!slot) return toast.error("Choose a slot.");
    mutation.mutate({
      patientId: patient.id,
      clinicId,
      clinicianId,
      scheduledAt: slot,
      reason,
      overbookReason,
      replacesId: moving?.id,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setNotice(null);
          setOverbookReason("");
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-[640px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            {moving ? "Move this appointment" : "Book an appointment"}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            Only doctors on the published roster can be booked. A full session needs a reason to overbook.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Patient
            </p>
            {moving ? (
              <p className="text-[13px]">
                <span className="font-medium">{moving.patient_name}</span>, now booked {moving.when} with {moving.clinician_name}
              </p>
            ) : (
              <PatientPicker value={patient} onSelect={setPatient} autoFocus />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Clinic">
              <SelectField
                className={inputClass}
                value={clinicId}
                onChange={(e) => {
                  setClinicId(e.target.value);
                  setClinicianId("");
                  setSlot("");
                  setNotice(null);
                }}
                required
              >
                <option value="">Choose a clinic…</option>
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Date">
              <input
                type="date"
                className={inputClass}
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setClinicianId("");
                  setSlot("");
                  setNotice(null);
                }}
                required
              />
            </Field>
          </div>

          <Field label="Session">
            {loadingSessions ? (
              <p className="text-[12px] text-muted-foreground">Loading sessions…</p>
            ) : !clinicId ? (
              <p className="text-[12px] text-muted-foreground">Choose a clinic first.</p>
            ) : sessions.length === 0 ? (
              <p className="text-[12px] text-[hsl(var(--warning))]">
                {sessionData?.away?.length ? sessionData.away.join(" ") : "No clinician has a session in this clinic on that day."}
              </p>
            ) : (
              <SelectField
                className={inputClass}
                value={clinicianId}
                onChange={(e) => {
                  setClinicianId(e.target.value);
                  setSlot("");
                  setNotice(null);
                }}
                required
              >
                <option value="">Choose a session…</option>
                {sessions.map((s) => (
                  <option key={`${s.clinician_id}-${s.start_time}`} value={s.clinician_id}>
                    {s.clinician_name} · {s.start_time}–{s.end_time} · {s.slot_minutes} min
                  </option>
                ))}
              </SelectField>
            )}
          </Field>

          {clinicianId && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Slot
                </p>
                {slotData?.capacity > 0 && (
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {slotData.booked}/{slotData.capacity} booked
                    {full && <span className="ml-1 text-[hsl(var(--warning))]">· full</span>}
                  </p>
                )}
              </div>
              {loadingSlots ? (
                <p className="text-[12px] text-muted-foreground">Loading slots…</p>
              ) : slots.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No free slots in this session.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {slots.map((s) => (
                    <button
                      key={s.at}
                      type="button"
                      disabled={s.taken}
                      onClick={() => setSlot(s.at)}
                      className={`rounded-md border px-2.5 py-1.5 text-[11.5px] tnum transition-colors ${
                        slot === s.at
                          ? "border-primary bg-primary text-primary-foreground"
                          : s.taken
                            ? "cursor-not-allowed border-border text-muted-foreground/40 line-through"
                            : "border-border text-foreground hover:bg-muted"
                      }`}
                    >
                      {formatTime(s.at)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <Field label="Reason for visit">
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>

          {notice && (
            <div className="rounded-lg border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.07] px-3 py-2.5">
              <p className="text-[12px] leading-relaxed text-[hsl(var(--warning))]">{notice.message}</p>
              {notice.nextFree && (
                <button
                  type="button"
                  className="mt-1.5 text-[11.5px] font-medium text-foreground underline"
                  onClick={() => setSlot(notice.nextFree)}
                >
                  Use the next free slot at {formatTime(notice.nextFree)}
                </button>
              )}
            </div>
          )}

          {notice?.needsOverbook && (
            <Field label="Reason for overbooking" hint="Recorded on the appointment and in the audit trail.">
              <input
                required
                className={inputClass}
                value={overbookReason}
                onChange={(e) => setOverbookReason(e.target.value)}
                placeholder="e.g. urgent review requested by the referring doctor"
              />
            </Field>
          )}

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending || !patient || !slot}>
              {mutation.isPending ? "Booking…" : notice?.needsOverbook ? "Overbook anyway" : "Book"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}