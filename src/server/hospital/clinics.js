import "server-only";
// Clinics and consulting sessions. A session is what makes a slot bookable:
// clinic + clinician + weekday + hours + capacity.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  writeAudit,
} from "@/server/hospital/access";
import { LIVE_SHIFT, doctorHours } from "@/server/hospital/availability";
import { addDays, lagosDay, slotsFor, weekdayOf, workingSlots } from "@/lib/hospital/bookingCore";

// How far ahead a roster is looked for when a session is set up.
const LOOK_AHEAD_DAYS = 120;
const lagosClock = (iso) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });
const nextDates = (weekday) => Array.from({ length: LOOK_AHEAD_DAYS }, (_, i) => addDays(lagosDay(), i)).filter((d) => weekdayOf(d) === weekday);

async function activeDepartment(db, staff, departmentId) {
  const department = await db.Department.get(departmentId).catch(() => null);
  if (!department || department.tenant_id !== staff.tenant_id || department.status === "inactive") {
    throw new AccessError("Choose a department from the Departments page.", "NOT_FOUND", 404);
  }
  return department;
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const getClinics = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    const [departments, clinics, schedules, staffRows, assignments] = await Promise.all([
      db.Department.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 100 }),
      db.Clinic.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 100 }),
      db.DoctorSchedule.filter({ tenant_id: staff.tenant_id }, { sort: "start_time", limit: 200 }),
      db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 200 }),
      db.UserRoleAssignment.filter(
        { tenant_id: staff.tenant_id, is_active: true, role_key: { $in: ["doctor", "nurse"] } },
        { limit: 200 },
      ),
    ]);

    const profiles = Object.fromEntries(asList(staffRows).map((s) => [s.id, s]));
    const seen = new Set();
    const people = asList(assignments)
      .map((a) => profiles[a.staff_id])
      .filter((s) => s && s.user_id && !seen.has(s.user_id) && seen.add(s.user_id));

    const today = lagosDay();
    const shifts = people.length
      ? asList(
          await db.RosterAssignment.filter(
            { tenant_id: staff.tenant_id, staff_id: { $in: people.map((p) => p.id) }, date: { $gte: today, $lte: addDays(today, LOOK_AHEAD_DAYS) }, status: { $in: LIVE_SHIFT } },
            { sort: "date", limit: 3000 },
          ),
        )
      : [];
    const userOf = Object.fromEntries(people.map((p) => [p.id, p.user_id]));
    const hours = { leave: [], shifts: shifts.map((s) => ({ clinician_id: userOf[s.staff_id], unit_id: s.unit_id, start_at: s.start_at, end_at: s.end_at })) };

    // Each rostered pattern once: department, weekday and hours.
    const clinicians = people.map((p) => {
      const patterns = new Map();
      for (const s of shifts) {
        if (s.staff_id !== p.id) continue;
        const pattern = { department_id: s.unit_id, weekday: weekdayOf(s.date), start: lagosClock(s.start_at), end: lagosClock(s.end_at) };
        patterns.set(Object.values(pattern).join("|"), pattern);
      }
      return { user_id: p.user_id, name: p.full_name, rostered: [...patterns.values()] };
    });

    const departmentList = asList(departments);
    const clinicList = asList(clinics).map((c) => ({ ...c, department: departmentList.find((d) => d.id === c.department_id)?.name || "" }));
    return {
      departments: departmentList.filter((d) => d.status !== "inactive").map((d) => ({ id: d.id, name: d.name })),
      clinics: clinicList,
      schedules: asList(schedules)
        .filter((s) => s.status !== "inactive")
        .map((s) => {
          const mine = { ...hours, department_id: clinicList.find((c) => c.id === s.clinic_id)?.department_id || "" };
          return { ...s, rostered: nextDates(s.weekday).some((date) => workingSlots(mine, s, date).length > 0) };
        }),
      clinicians,
    };
  });

export const saveClinic = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      code: z.string().min(2).max(10),
      departmentId: z.string().min(1, "Choose a department.").max(60),
      slotMinutes: z.number().min(5).max(120).optional(),
      status: z.enum(["active", "inactive"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    const department = await activeDepartment(db, staff, data.departmentId);
    const payload = {
      tenant_id: staff.tenant_id,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      department_id: department.id,
      department: department.name,
      slot_minutes: data.slotMinutes || 20,
      status: data.status || "active",
    };

    const clash = asList(await db.Clinic.filter({ tenant_id: staff.tenant_id, code: payload.code }, { limit: 5 }));
    if (clash.some((c) => c.id !== data.id)) {
      throw new AccessError(`A clinic already uses the queue prefix ${payload.code}.`, "DUPLICATE", 409);
    }

    let saved;
    if (data.id) {
      const existing = await db.Clinic.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw new AccessError("Clinic not found.", "NOT_FOUND", 404);
      }
      saved = await db.Clinic.update(data.id, { ...payload, branch_id: department.branch_id || existing.branch_id || staff.branch_id || "" });
    } else {
      saved = await db.Clinic.create({ ...payload, branch_id: department.branch_id || staff.branch_id || "" });
    }

    await writeAudit(db, staff, {
      action: data.id ? "update" : "create",
      resourceType: "Clinic",
      resourceId: saved.id,
      purpose: "configuration",
      detail: `${saved.name} (${saved.code}) saved`,
    });

    return saved;
  });

export const saveSchedule = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      clinicId: z.string().min(1),
      clinicianId: z.string().min(1),
      clinicianName: z.string().max(80).optional(),
      weekday: z.number().min(0).max(6),
      startTime: time,
      endTime: time,
      slotMinutes: z.number().min(5).max(120).optional(),
      capacity: z.number().min(1).max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    if (data.endTime <= data.startTime) {
      throw new AccessError("The session must end after it starts.", "BAD_SESSION", 400);
    }

    const clinic = await db.Clinic.get(data.clinicId).catch(() => null);
    if (!clinic) throw new AccessError("Clinic not found.", "NOT_FOUND", 404);
    if (clinic.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Clinic", data.clinicId);

    // The roster comes first: at least one coming date must be fully covered by
    // published shifts in this clinic's department.
    if (!clinic.department_id) throw new AccessError(`Choose a department for ${clinic.name} first.`, "NO_DEPARTMENT", 400);
    const today = lagosDay();
    const planned = { clinician_id: data.clinicianId, start_time: data.startTime, end_time: data.endTime, slot_minutes: data.slotMinutes || clinic.slot_minutes || 20 };
    const hours = await doctorHours(db, { tenantId: staff.tenant_id, clinic, clinicianIds: [data.clinicianId], from: today, to: addDays(today, LOOK_AHEAD_DAYS) });
    const covered = nextDates(data.weekday).some((date) => {
      const all = slotsFor(planned, date);
      return all.length > 0 && workingSlots(hours, planned, date).length === all.length;
    });
    if (!covered) {
      throw new AccessError(
        `${data.clinicianName || "This doctor"} has no published roster shift covering ${data.startTime} to ${data.endTime} on that day in this clinic's department. Add the shift to the roster and publish it first.`,
        "NOT_ROSTERED",
        400,
      );
    }

    const clash = asList(
      await db.DoctorSchedule.filter(
        {
          tenant_id: staff.tenant_id,
          clinician_id: data.clinicianId,
          weekday: data.weekday,
          status: "active",
        },
        { limit: 20 },
      ),
    ).filter((s) => data.startTime < s.end_time && data.endTime > s.start_time);
    if (clash.length) {
      throw new AccessError(
        `That clinician already has a session from ${clash[0].start_time} to ${clash[0].end_time} on that day.`,
        "OVERLAP",
        409,
      );
    }

    const schedule = await db.DoctorSchedule.create({
      tenant_id: staff.tenant_id,
      branch_id: clinic.branch_id || staff.branch_id || "",
      clinic_id: clinic.id,
      clinician_id: data.clinicianId,
      clinician_name: data.clinicianName || "",
      weekday: data.weekday,
      start_time: data.startTime,
      end_time: data.endTime,
      slot_minutes: data.slotMinutes || clinic.slot_minutes || 20,
      capacity: data.capacity || 12,
      status: "active",
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "DoctorSchedule",
      resourceId: schedule.id,
      purpose: "configuration",
      detail: `${clinic.name}: ${data.clinicianName || "clinician"} ${data.startTime}–${data.endTime}`,
    });

    return schedule;
  });

export const retireSchedule = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ scheduleId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    const schedule = await db.DoctorSchedule.get(data.scheduleId).catch(() => null);
    if (!schedule) throw new AccessError("Session not found.", "NOT_FOUND", 404);
    if (schedule.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "DoctorSchedule", data.scheduleId);
    }

    const updated = await db.DoctorSchedule.update(schedule.id, { status: "inactive" });
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "DoctorSchedule",
      resourceId: schedule.id,
      purpose: "configuration",
      detail: `Session ${schedule.start_time}–${schedule.end_time} retired`,
    });
    return updated;
  });