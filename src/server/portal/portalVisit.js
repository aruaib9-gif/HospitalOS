import "server-only";
// The day of the visit: check in from the phone, then follow the live journey.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { checkinWindow, dayBounds, lagosTime } from "@/lib/hospital/bookingCore";
import { cached } from "@/server/hospital/cache";
import { issueTicket } from "@/server/hospital/checkin";
import { flowSetting, refreshFlow } from "@/server/hospital/flow";
import { patientView } from "@/lib/hospital/flowCore";
import { bookingSetting } from "@/server/portal/booking";
import { clinicHidden } from "@/lib/portal/portalCore";
import { auditPortal, changed, loadPortal, portalActor, portalSetting, requirePerson, today } from "@/server/portal/portal";

const id = z.string().min(1).max(60);
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified) throw notFound("Record");
  const setting = await portalSetting(portal.db, person.tenant_id);
  return { portal, db: portal.db, person, hidden: (clinicId) => clinicHidden(person.relation, person.birth_date, clinicId, today(), setting) };
}

async function todaysJourney(db, person) {
  const rows = asList(await db.VisitJourney.filter({ tenant_id: person.tenant_id, patient_id: person.id, journey_date: today() }, { sort: "-arrived_at", limit: 5 }));
  return rows.find((j) => j.status === "active") || rows[0] || null;
}

export const getVisit = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, hidden } = await open(context, data.patientId);
    // The page checks often; the trail needs one line per look, not per check.
    await cached(`visit-audit:${portal.user.id}:${person.id}`, 600, () => auditPortal(portal, person, { action: "read", detail: "Opened today's visit" }));

    const journey = await todaysJourney(db, person);
    if (journey && hidden(journey.clinic_id)) return { private: true };
    const { start, end } = dayBounds(today());
    const [rules, rows] = await Promise.all([
      bookingSetting(db, person.tenant_id),
      db.Appointment.filter({ tenant_id: person.tenant_id, patient_id: person.id, status: { $in: ["booked", "confirmed"] }, scheduled_at: { $gte: start, $lt: end } }, { sort: "scheduled_at", limit: 5 }),
    ]);
    const appointments = asList(rows)
      .filter((a) => !hidden(a.clinic_id))
      .map((a) => ({ id: a.id, clinic: a.clinic_name || "Clinic", at: a.scheduled_at, checkin: checkinWindow(a.scheduled_at, rules.checkin_minutes) }));
    const base = { appointments, directions: rules.directions, entrance_code: !!rules.entrance_token };
    if (!journey) return base;

    const [setting, steps, points] = await Promise.all([
      flowSetting(db, person.tenant_id),
      db.JourneyStep.filter({ tenant_id: person.tenant_id, journey_id: journey.id }, { sort: "sequence", limit: 60 }),
      cached(`portal-points:${person.tenant_id}`, 30, async () => asList(await db.ServicePoint.filter({ tenant_id: person.tenant_id, is_active: true }, { limit: 100 }))),
    ]);
    return { ...base, view: patientView({ journey, steps: asList(steps), points, setting }) };
  });

export const checkInOnline = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, appointmentId: id, entranceToken: z.string().max(64) }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, hidden } = await open(context, data.patientId, { live: true });
    const appointment = asList(await db.Appointment.filter({ id: data.appointmentId, tenant_id: person.tenant_id, patient_id: person.id }, { limit: 1 }))[0];
    if (!appointment || hidden(appointment.clinic_id)) throw notFound("Appointment");
    if (appointment.status === "arrived") return { ok: true };
    if (!["booked", "confirmed"].includes(appointment.status)) refuse("This appointment is not open for check-in. Please go to reception.");

    const rules = await bookingSetting(db, person.tenant_id);
    const { from, to } = checkinWindow(appointment.scheduled_at, rules.checkin_minutes);
    const now = new Date().toISOString();
    if (now < from || now > to) refuse(`You can check in from ${lagosTime(from)} to ${lagosTime(to)} on the day${now > to ? ". Please go to reception" : ""}.`);
    if (!rules.entrance_token || data.entranceToken !== rules.entrance_token) refuse("Scan the code at the hospital entrance to show you are here, or ask reception to check you in.");

    // Two taps, or a parent and a child together: only one goes on.
    const mine = await db.Appointment.updateMany({ id: appointment.id, status: { $in: ["booked", "confirmed"] } }, { $set: { status: "arrived", arrived_at: now } });
    if (!changed(mine)) return { ok: true };
    try {
      const [patient, clinic] = await Promise.all([db.Patient.get(person.id), db.Clinic.get(appointment.clinic_id)]);
      await issueTicket(db, portalActor(portal, person), { patient, clinic, appointment, clientRef: `portal-${appointment.id}` });
    } catch (error) {
      await db.Appointment.update(appointment.id, { status: appointment.status, arrived_at: "" });
      throw error;
    }
    await auditPortal(portal, person, { action: "update", resourceType: "Appointment", resourceId: appointment.id, detail: "Checked in at the entrance" });
    return { ok: true };
  });

export const stepOut = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, out: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, hidden } = await open(context, data.patientId);
    const journey = await todaysJourney(db, person);
    if (!journey || journey.status !== "active" || hidden(journey.clinic_id)) throw notFound("Visit");
    if (!!journey.stepped_out !== data.out) {
      await db.VisitJourney.update(journey.id, { stepped_out: data.out });
      await auditPortal(portal, person, { action: "update", resourceType: "VisitJourney", resourceId: journey.id, detail: data.out ? "Stepped out" : "Came back" });
      await refreshFlow(db, person.tenant_id);
    }
    return { ok: true };
  });
