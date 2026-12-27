import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import PortalError from "@/components/portal/PortalError";
import SlotPicker from "@/components/portal/SlotPicker";
import TextField from "@/components/portal/TextField";
import Button from "@/components/ui-kit/Button";
import { whenText } from "@/lib/hospital/bookingCore";
import { formatMoney } from "@/lib/hospital/format";
import { bookOnline, joinWaitlist } from "@/lib/portal/portalBooking";
import { useBookingChoices, useFreeSlots, usePortalAction } from "@/lib/portal/usePortal";
import { withSearch } from "@/lib/href";

export default function BookingForm({ person, move, startClinic = "" }) {
  const router = useRouter();
  const choices = useBookingChoices(person.id);
  const [clinicId, setClinicId] = useState(startClinic);
  const [clinicianId, setClinicianId] = useState("");
  const [slot, setSlot] = useState(null);
  const [reason, setReason] = useState("");
  const free = useFreeSlots({ patientId: person.id, clinicId, clinicianId });
  const book = usePortalAction(bookOnline, (result) => {
    if (result.ok) router.push(withSearch("/portal/appointments", { person: person.id }));
    else setSlot(null);
  });
  const wait = usePortalAction(joinWaitlist);

  if (choices.error) return <PortalError error={choices.error} />;
  if (!choices.data) return <div className="h-48 animate-pulse rounded-xl bg-muted" />;
  const { data } = choices;
  if (!data.clinics.length) return <p className="rounded-xl bg-muted px-4 py-3">No clinic takes online bookings here. Please call or visit the hospital.</p>;
  if (data.missing_cover) return <p className="rounded-xl bg-muted px-4 py-3">We do not have your HMO name and member number. Bring your card to reception, or call the hospital, and then book.</p>;

  const clinic = data.clinics.find((c) => c.id === clinicId);
  const refused = book.data && !book.data.ok;
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        book.mutate({ patientId: person.id, clinicId, clinicianId: slot.clinician_id, at: slot.at, reason: reason || undefined, replacesId: move });
      }}
    >
      <TextField
        label="Clinic"
        required
        disabled={!!move}
        value={clinicId}
        onChange={(e) => {
          setClinicId(e.target.value);
          setClinicianId("");
          setSlot(null);
        }}
        options={[["", "Choose"], ...data.clinics.map((c) => [c.id, [c.name, c.branch].filter(Boolean).join(", ")])]}
      />
      {clinic?.doctors.length > 1 && (
        <TextField
          label="Doctor"
          value={clinicianId}
          onChange={(e) => {
            setClinicianId(e.target.value);
            setSlot(null);
          }}
          options={[["", "Any doctor"], ...clinic.doctors.map((d) => [d.id, d.name])]}
        />
      )}
      {refused && (
        <p role="alert" className="rounded-xl bg-muted px-4 py-3">
          {book.data.message} {book.data.next && `The next free time is ${whenText(book.data.next.at)}.`}
        </p>
      )}
      <PortalError error={free.error} />
      {clinic && free.isLoading && <div className="h-32 animate-pulse rounded-xl bg-muted" />}
      {clinic && free.data && (
        <SlotPicker
          key={`${clinicId}${clinicianId}`}
          days={free.data.days}
          next={free.data.next}
          slot={slot}
          onPick={setSlot}
          waitlist={
            free.data.days.some((d) => !d.slots.length) &&
            (wait.data ? (
              <p className="text-[15px]">
                {person.name} is on the waitlist. We tell you if an earlier time opens.{" "}
                <Link href={withSearch("/portal/appointments", { person: person.id })} className="font-medium text-primary underline">
                  See appointments
                </Link>
              </p>
            ) : (
              <Button variant="outline" className="h-12 px-4 text-[16px]" disabled={wait.isPending} onClick={() => wait.mutate({ patientId: person.id, clinicId, clinicianId, replacesId: move })}>
                Tell me if an earlier time opens
              </Button>
            ))
          }
        />
      )}
      <PortalError error={wait.error} />
      {slot && (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4">
          <h2 className="text-[18px] font-semibold">
            {person.name}, {whenText(slot.at)}
          </h2>
          <p>
            {clinic.name}
            {slot.clinician_name && `, ${slot.clinician_name}`}
          </p>
          {!move && <TextField label="Why do you want to come? (you can leave this empty)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
          {!move && data.deposit_kobo > 0 && (
            <p className="text-[15px]">
              This clinic needs a deposit of {formatMoney(data.deposit_kobo)}. If it is not on your hospital account yet, we hold the time for {data.hold_minutes} minutes while you pay the cashier.
            </p>
          )}
          <p className="text-[15px] text-muted-foreground">You can change or cancel until {data.cancel_hours} hours before. {data.cancel_policy}</p>
          <PortalError error={book.error} />
          <Button type="submit" disabled={book.isPending} className="h-14 w-full text-[17px]">
            {book.isPending ? "Booking..." : move ? "Move to this time" : "Book this time"}
          </Button>
        </section>
      )}
    </form>
  );
}
