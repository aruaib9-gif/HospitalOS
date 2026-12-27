import "server-only";
// Every five minutes: confirm paid holds, let go of expired ones (which offers
// the slot to the next person waiting), and send appointment reminders.
import { asList } from "@/server/hospital/access";
import { reminderDue, whenText } from "@/lib/hospital/bookingCore";
import { endHold } from "@/server/portal/booking";
import { confirmPaid } from "@/server/portal/holds";
import { sendToPatient } from "@/server/portal/message";
import { changed, nowIso } from "@/server/portal/portal";
import { publishDue } from "@/server/portal/release";
import { runServiceTick } from "@/server/portal/serviceTick";

export async function runPortalTick(db) {
  const done = { results: await publishDue(db), ...(await runServiceTick(db)), confirmed: 0, released: 0, reminded: 0 };

  for (const hold of asList(await db.Appointment.filter({ status: "held" }, { sort: "hold_expires_at", limit: 200 }))) {
    if (hold.hold_kind === "payment" && hold.hold_expires_at > nowIso()) {
      if (await confirmPaid(db, hold)) done.confirmed += 1;
    } else if (hold.hold_expires_at <= nowIso()) {
      if (hold.hold_kind === "offer") await db.WaitlistEntry.updateMany({ id: hold.waitlist_id, status: "offered" }, { $set: { status: "missed" } });
      await endHold(db, hold, hold.hold_kind === "offer" ? "Waitlist offer ran out" : "Deposit not received in time");
      await sendToPatient(db, hold, { category: "service", kind: "hold_ended", text: `The time we held for you on ${whenText(hold.scheduled_at)} has been given up. You can book again.` });
      done.released += 1;
    }
  }

  const now = Date.now();
  const soon = asList(
    await db.Appointment.filter({ status: { $in: ["booked", "confirmed"] }, scheduled_at: { $gt: nowIso(), $lte: new Date(now + 86_400_000).toISOString() } }, { sort: "scheduled_at", limit: 2000 }),
  );
  for (const a of soon) {
    const due = reminderDue(a, now);
    if (!due) continue;
    const flag = due === "day" ? "reminded_day" : "reminded_hours";
    const mine = await db.Appointment.updateMany({ id: a.id, [flag]: { $ne: true } }, { $set: { [flag]: true } });
    if (!changed(mine)) continue;
    done.reminded += await sendToPatient(db, a, { category: "reminder", kind: "reminder", text: `Reminder: your appointment is on ${whenText(a.scheduled_at)}.` });
  }
  return done;
}
