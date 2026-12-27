import BookAppointmentDialog from "@/components/queue/BookAppointmentDialog";
import Button from "@/components/ui-kit/Button";
import Panel from "@/components/ui-kit/Panel";

// The alert after a doctor's leave is approved. A patient leaves this list as
// soon as they are moved or cancelled, or the leave is.
export default function PatientsToMove({ rows, total, clinics, busy, onCancel }) {
  if (!rows.length) return null;
  return (
    <Panel
      className="mt-4 border-[hsl(var(--warning))]/50"
      title={`${total} booked ${total === 1 ? "patient" : "patients"} to move: the doctor is on leave`}
    >
      <ul className="divide-y divide-border">
        {rows.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium">
                {a.patient_name} <span className="font-mono text-[11px] text-muted-foreground">{a.mrn}</span>
              </p>
              <p className="text-[12px] text-muted-foreground">
                {a.when}, {a.clinician_name}, {a.clinic_name}
              </p>
            </div>
            {a.phone && (
              <a href={`tel:${a.phone}`} className="text-[12px] font-medium text-primary underline">
                {a.phone}
              </a>
            )}
            <BookAppointmentDialog clinics={clinics} defaultClinicId={a.clinic_id} moving={a} trigger={<Button size="sm">Move</Button>} />
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onCancel(a)}>
              Cancel booking
            </Button>
          </li>
        ))}
      </ul>
      {total > rows.length && <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">The next {total - rows.length} appear as you clear these.</p>}
    </Panel>
  );
}
