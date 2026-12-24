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

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const getClinics = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    const [clinics, schedules, staffRows, assignments] = await Promise.all([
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
    const clinicians = asList(assignments)
      .map((a) => profiles[a.staff_id])
      .filter((s) => s && s.user_id && !seen.has(s.user_id) && seen.add(s.user_id))
      .map((s) => ({ user_id: s.user_id, name: s.full_name }));

    return {
      clinics: asList(clinics),
      schedules: asList(schedules),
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
      department: z.string().max(80).optional(),
      slotMinutes: z.number().min(5).max(120).optional(),
      status: z.enum(["active", "inactive"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "clinic.manage" });

    const payload = {
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      department: data.department || "",
      slot_minutes: data.slotMinutes || 20,
      status: data.status || "active",
    };

    let saved;
    if (data.id) {
      const existing = await db.Clinic.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw new AccessError("Clinic not found.", "NOT_FOUND", 404);
      }
      saved = await db.Clinic.update(data.id, payload);
    } else {
      const clash = asList(
        await db.Clinic.filter(
          { tenant_id: staff.tenant_id, code: payload.code },
          { limit: 1 },
        ),
      );
      if (clash.length) {
        throw new AccessError(`A clinic already uses the queue prefix ${payload.code}.`, "DUPLICATE", 409);
      }
      saved = await db.Clinic.create(payload);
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