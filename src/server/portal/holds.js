import "server-only";
// Bookings waiting for a deposit are confirmed as soon as the money is there.
import { asList } from "@/server/hospital/access";
import { whenText } from "@/lib/hospital/bookingCore";
import { confirmHold, depositCovered } from "@/server/portal/booking";
import { sendToPatient } from "@/server/portal/message";

export async function confirmPaid(db, hold) {
  if (!(await depositCovered(db, hold)) || !(await confirmHold(db, hold))) return false;
  await sendToPatient(db, hold, { category: "service", kind: "appointment_booked", text: `We have your deposit. Your appointment is booked for ${whenText(hold.scheduled_at)}.` });
  return true;
}

export async function confirmPaidHolds(db, own) {
  const holds = asList(await db.Appointment.filter({ ...own, status: "held", hold_kind: "payment" }, { sort: "hold_expires_at", limit: 20 }));
  for (const hold of holds) await confirmPaid(db, hold);
}
