import "server-only";
// Workforce configuration: units, shift templates, minimum staffing, the
// fatigue rules and the public-holiday calendar the roster is measured against.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import {
  DEFAULT_SETTING,
  addDays,
  ensureWorkforceSeed,
  todayStr,
  workforceSetting,
} from "@/server/hospital/workforce";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

// Fixed-date Nigerian national holidays. The moveable ones (Eid, Easter) are
// entered by the facility each year, which is why the calendar is editable.
const FIXED_HOLIDAYS = [
  { date: "01-01", name: "New Year's Day" },
  { date: "05-01", name: "Workers' Day" },
  { date: "06-12", name: "Democracy Day" },
  { date: "10-01", name: "Independence Day" },
  { date: "12-25", name: "Christmas Day" },
  { date: "12-26", name: "Boxing Day" },
];

export const getWorkforceSettings = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    await ensureWorkforceSeed(db, staff.tenant_id);

    const today = todayStr();
    const [units, templates, requirements, holidays, setting, bodies, staffRows] = await Promise.all([
      db.Unit.filter({ tenant_id: staff.tenant_id }, { sort: "sort_order", limit: 80 }),
      db.ShiftTemplate.filter({ tenant_id: staff.tenant_id }, { sort: "sort_order", limit: 200 }),
      db.StaffingRequirement.filter({ tenant_id: staff.tenant_id }, { limit: 300 }),
      db.PublicHoliday.filter(
        { tenant_id: staff.tenant_id, date: { $gte: addDays(today, -400), $lte: addDays(today, 500) } },
        { sort: "date", limit: 300 },
      ),
      workforceSetting(db, staff.tenant_id),
      db.ProfessionalBody.filter({ tenant_id: staff.tenant_id }, { sort: "code", limit: 40 }),
      db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { sort: "full_name", limit: 300 }),
    ]);

    return {
      units: asList(units),
      templates: asList(templates),
      requirements: asList(requirements),
      holidays: asList(holidays),
      bodies: asList(bodies),
      staff: asList(staffRows).map((p) => ({ id: p.id, name: p.full_name })),
      setting: { ...DEFAULT_SETTING, ...setting },
      today,
    };
  });

export const saveUnit = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      code: z.string().max(12).optional(),
      unitType: z.enum(["ward", "icu", "theatre", "opd", "emergency", "lab", "pharmacy", "imaging", "other"]),
      bedCapacity: z.number().min(0).max(500).optional(),
      requiredCertifications: z.array(z.string().max(24)).max(10).optional(),
      headStaffId: z.string().max(60).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const head = data.headStaffId
      ? await db.StaffProfile.get(data.headStaffId).catch(() => null)
      : null;

    const payload = {
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || "",
      name: data.name.trim(),
      code: (data.code || data.name.slice(0, 6)).trim().toUpperCase(),
      unit_type: data.unitType,
      bed_capacity: Number(data.bedCapacity) || 0,
      required_certifications: data.requiredCertifications || [],
      head_staff_id: data.headStaffId || "",
      head_name: head?.full_name || "",
      is_active: data.isActive !== false,
    };

    let saved;
    if (data.id) {
      const existing = await db.Unit.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) throw new AccessError("Unit not found.", "NOT_FOUND", 404);
      saved = await db.Unit.update(existing.id, payload);
    } else {
      saved = await db.Unit.create(payload);
    }
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Unit",
      resourceId: saved.id,
      detail: `Unit "${payload.name}" configured`,
    });
    return saved;
  });

export const saveShiftTemplate = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      unitId: z.string().min(1),
      code: z.string().min(1).max(8),
      name: z.string().min(2).max(40),
      roleKey: z.string().max(40).optional(),
      kind: z.enum(["day", "evening", "night", "call", "post_call"]),
      startTime: timeStr,
      endTime: timeStr,
      durationHours: z.number().min(0.5).max(30).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const unit = await db.Unit.get(data.unitId).catch(() => null);
    if (!unit || unit.tenant_id !== staff.tenant_id) throw new AccessError("Unit not found.", "NOT_FOUND", 404);

    const start = new Date(`2000-01-01T${data.startTime}:00Z`);
    let end = new Date(`2000-01-01T${data.endTime}:00Z`);
    if (end <= start) end = new Date(end.getTime() + 86_400_000);
    const hours = Math.round(((end - start) / 3_600_000) * 10) / 10;

    const payload = {
      tenant_id: staff.tenant_id,
      unit_id: unit.id,
      unit_name: unit.name,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      role_key: data.roleKey || "",
      kind: data.kind,
      start_time: data.startTime,
      end_time: data.endTime,
      duration_hours: Number(data.durationHours) || hours,
      is_active: data.isActive !== false,
    };

    let saved;
    if (data.id) {
      const existing = await db.ShiftTemplate.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) throw new AccessError("Shift not found.", "NOT_FOUND", 404);
      saved = await db.ShiftTemplate.update(existing.id, payload);
    } else {
      saved = await db.ShiftTemplate.create(payload);
    }
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "ShiftTemplate",
      resourceId: saved.id,
      detail: `${unit.name} shift ${payload.code} ${payload.start_time}–${payload.end_time}`,
    });
    return saved;
  });

export const saveStaffingRequirement = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      unitId: z.string().min(1),
      shiftTemplateId: z.string().min(1),
      roleKey: z.string().min(2).max(40),
      grade: z.string().max(30).optional(),
      minStaff: z.number().min(0).max(100),
      requiredCertification: z.string().max(24).optional(),
      patientRatio: z.number().min(0).max(50).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const template = await db.ShiftTemplate.get(data.shiftTemplateId).catch(() => null);
    if (!template || template.tenant_id !== staff.tenant_id) throw new AccessError("Shift not found.", "NOT_FOUND", 404);

    const payload = {
      tenant_id: staff.tenant_id,
      unit_id: data.unitId,
      shift_template_id: data.shiftTemplateId,
      role_key: data.roleKey,
      grade: data.grade || "",
      min_staff: Number(data.minStaff) || 0,
      required_certification: data.requiredCertification || "",
      patient_ratio: Number(data.patientRatio) || 0,
      is_active: data.isActive !== false,
    };

    let saved;
    if (data.id) {
      const existing = await db.StaffingRequirement.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) throw new AccessError("Requirement not found.", "NOT_FOUND", 404);
      saved = await db.StaffingRequirement.update(existing.id, payload);
    } else {
      saved = await db.StaffingRequirement.create(payload);
    }
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StaffingRequirement",
      resourceId: saved.id,
      detail: `${template.name}: ${payload.min_staff} × ${payload.role_key}${payload.required_certification ? ` (${payload.required_certification})` : ""}`,
    });
    return saved;
  });

export const saveWorkforceSetting = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      licenceEnforcement: z.enum(["block", "warn"]),
      licenceGraceDays: z.number().min(0).max(90),
      onDutyAccess: z.boolean(),
      onDutyGraceMinutes: z.number().min(0).max(240),
      expiryAlertDays: z.array(z.number().min(1).max(365)).max(6),
      maxHoursWeek: z.number().min(24).max(100),
      minRestHours: z.number().min(4).max(24),
      maxConsecutiveNights: z.number().min(1).max(14),
      maxConsecutiveDays: z.number().min(1).max(21),
      postCallOff: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    await ensureWorkforceSeed(db, staff.tenant_id);

    const payload = {
      tenant_id: staff.tenant_id,
      licence_enforcement: data.licenceEnforcement,
      licence_grace_days: data.licenceGraceDays,
      on_duty_access: data.onDutyAccess,
      on_duty_grace_minutes: data.onDutyGraceMinutes,
      expiry_alert_days: [...new Set(data.expiryAlertDays)].sort((a, b) => b - a),
      max_hours_week: data.maxHoursWeek,
      min_rest_hours: data.minRestHours,
      max_consecutive_nights: data.maxConsecutiveNights,
      max_consecutive_days: data.maxConsecutiveDays,
      post_call_off: data.postCallOff,
      updated_by_id: staff.user_id,
      updated_by_name: staff.full_name,
      updated_at: new Date().toISOString(),
    };

    const existing = asList(
      await db.WorkforceSetting.filter({ tenant_id: staff.tenant_id }, { limit: 1 }),
    )[0];

    const saved = existing
      ? await db.WorkforceSetting.update(existing.id, payload)
      : await db.WorkforceSetting.create({
          ...payload,
          qr_secret: `ward-${Math.random().toString(36).slice(2, 10)}`,
        });

    await writeAudit(db, staff, {
      action: "settings_update",
      resourceType: "WorkforceSetting",
      resourceId: saved.id,
      detail: `Licence enforcement ${data.licenceEnforcement}, ${data.minRestHours} h rest, ${data.maxHoursWeek} h/week`,
    });
    return saved;
  });

export const saveHoliday = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().optional(), date: dateStr, name: z.string().min(2).max(80) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const payload = {
      tenant_id: staff.tenant_id,
      date: data.date,
      name: data.name.trim(),
      year: Number(data.date.slice(0, 4)),
      is_national: true,
      created_by_name: staff.full_name,
    };
    const saved = data.id
      ? await db.PublicHoliday.update(data.id, payload)
      : await db.PublicHoliday.create(payload);
    return saved;
  });

export const deleteHoliday = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const row = await db.PublicHoliday.get(data.id).catch(() => null);
    if (!row || row.tenant_id !== staff.tenant_id) throw new AccessError("Holiday not found.", "NOT_FOUND", 404);
    await db.PublicHoliday.delete(row.id);
    return { ok: true };
  });

export const seedHolidayYear = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ year: z.number().min(2020).max(2100) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const existing = asList(
      await db.PublicHoliday.filter(
        { tenant_id: staff.tenant_id, year: data.year },
        { limit: 60 },
      ),
    );
    const have = new Set(existing.map((h) => h.date));
    const rows = FIXED_HOLIDAYS.map((h) => ({
      tenant_id: staff.tenant_id,
      date: `${data.year}-${h.date}`,
      name: h.name,
      year: data.year,
      is_national: true,
      created_by_name: staff.full_name,
    })).filter((h) => !have.has(h.date));

    if (rows.length) await db.PublicHoliday.bulkCreate(rows);
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "PublicHoliday",
      detail: `${rows.length} fixed holiday(s) added for ${data.year}`,
    });
    return { added: rows.length };
  });