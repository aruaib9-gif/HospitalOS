import "server-only";
// When a doctor can really be booked: on a published roster shift in the
// clinic's department, and not on approved leave. Reception, the patient portal
// and clinic setup all ask here. The rule itself is worksAt in bookingCore.
import { asList, sharedScope } from "@/server/hospital/access";
import { UPCOMING, addDays, dayBounds, lagosDay, onLeave } from "@/lib/hospital/bookingCore";

// A shift added or swapped after publishing counts straight away.
export const LIVE_SHIFT = ["published", "changed"];

export async function doctorHours(db, { tenantId, clinic, clinicianIds, from, to }) {
  const ids = [...new Set(clinicianIds)];
  const base = { department_id: clinic.department_id || "", shifts: [], leave: [] };
  if (!ids.length) return base;
  const people = asList(await db.StaffProfile.filter({ tenant_id: tenantId, user_id: { $in: ids }, is_active: true }, { limit: 300 }));
  if (!people.length) return base;
  const userOf = new Map(people.map((p) => [p.id, p.user_id]));
  const mine = { tenant_id: tenantId, staff_id: { $in: [...userOf.keys()] } };
  const [shifts, leave] = await Promise.all([
    // A night shift belongs to the day it starts on.
    db.RosterAssignment.filter({ ...mine, date: { $gte: addDays(from, -1), $lte: to }, status: { $in: LIVE_SHIFT } }, { sort: "date", limit: 3000 }),
    db.LeaveRequest.filter({ ...mine, status: "approved", start_date: { $lte: to }, end_date: { $gte: from } }, { limit: 300 }),
  ]);
  return {
    ...base,
    shifts: asList(shifts).map((s) => ({ clinician_id: userOf.get(s.staff_id), unit_id: s.unit_id, start_at: s.start_at, end_at: s.end_at })),
    leave: asList(leave).map((l) => ({ clinician_id: userOf.get(l.staff_id), start_date: l.start_date, end_date: l.end_date })),
  };
}

// Patients still booked with a doctor who is now on approved leave.
// Read from the bookings every time, so a moved patient drops off by itself.
export async function bookedDuringLeave(db, { tenantId, staff = null, staffId = "" }) {
  const today = lagosDay();
  const leave = asList(
    await db.LeaveRequest.filter({ tenant_id: tenantId, status: "approved", end_date: { $gte: today }, ...(staffId ? { staff_id: staffId } : {}) }, { sort: "start_date", limit: 300 }),
  ).filter((l) => l.user_id);
  if (!leave.length) return [];
  const last = leave.reduce((max, l) => (l.end_date > max ? l.end_date : max), today);
  const hours = { leave: leave.map((l) => ({ clinician_id: l.user_id, start_date: l.start_date, end_date: l.end_date })) };
  const rows = asList(
    await db.Appointment.filter(
      {
        tenant_id: tenantId,
        ...(staff ? sharedScope(staff) : {}),
        clinician_id: { $in: [...new Set(leave.map((l) => l.user_id))] },
        status: { $in: UPCOMING },
        scheduled_at: { $gte: new Date().toISOString(), $lt: dayBounds(last).end },
      },
      { sort: "scheduled_at", limit: 1000 },
    ),
  );
  return rows.filter((a) => onLeave(hours, a.clinician_id, lagosDay(a.scheduled_at)));
}
