import "server-only";
// Staff side: what patients sent for review, and the online booking rules.
import { signedFileUrl } from "@/server/files";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadPatient, notFound, writeAudit } from "@/server/hospital/access";
import { BOOKING_DEFAULT } from "@/lib/hospital/bookingCore";
import { forget } from "@/server/hospital/cache";
import { newToken } from "@/server/hospital/flow";
import { sendToPatient } from "@/server/portal/message";
import { changed, nameOf, nowIso } from "@/server/portal/portal";

const id = z.string().min(1).max(60);
const HEALTH = ["allergy", "other_health", "document"];

// Health information needs a clinician. Data requests have their own register.
export const listSubmissions = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ group: z.literal("health") }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "emr.write" });
    const rows = asList(await db.PatientSubmission.filter({ tenant_id: staff.tenant_id, status: "submitted", kind: { $in: HEALTH } }, { sort: "submitted_at", limit: 100 }));
    const ids = [...new Set(rows.map((r) => r.patient_id))];
    const patients = ids.length ? asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: ids } }, { limit: 100 })) : [];
    const visible = Object.fromEntries(patients.filter((p) => !p.restricted && (!actor.branchIds || !p.branch_id || actor.branchIds.includes(p.branch_id))).map((p) => [p.id, p]));
    await writeAudit(db, staff, { action: "read", resourceType: "PatientSubmission", purpose: "patient portal", detail: `Opened the ${data.group} review list` });
    return {
      hidden: rows.filter((r) => !visible[r.patient_id]).length,
      items: rows
        .filter((r) => visible[r.patient_id])
        .map((r) => ({ id: r.id, kind: r.kind, substance: r.substance, reaction: r.reaction, text: r.text, at: r.submitted_at, by: r.submitted_by_name, relation: r.submitted_by_relation, patient_id: r.patient_id, patient: nameOf(visible[r.patient_id]), mrn: visible[r.patient_id].mrn })),
    };
  });

export const decideSubmission = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id,
      accept: z.boolean(),
      note: z.string().trim().max(300),
      allergy: z.object({ substance: z.string().trim().min(2).max(120), reaction: z.string().trim().max(200), severity: z.enum(["mild", "moderate", "severe", "life_threatening"]), verification: z.enum(["confirmed", "unconfirmed"]) }).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const row = await db.PatientSubmission.get(data.id).catch((error) => {
      if (error?.status === 404) return null;
      throw error;
    });
    if (!row || !HEALTH.includes(row.kind)) throw notFound("Request");
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    if (row.tenant_id !== staff.tenant_id) throw notFound("Request");
    const { patient } = await loadPatient(db, staff, row.patient_id);
    if (!data.accept && data.note.length < 5) throw new AccessError("Say why, so the next person understands.", "REFUSED", 400);
    if (data.accept && row.kind === "allergy" && !data.allergy) throw new AccessError("Check the allergy details first.", "REFUSED", 400);

    // One decision only, however many people have the list open.
    const mine = await db.PatientSubmission.updateMany(
      { id: row.id, status: "submitted" },
      { $set: { status: data.accept ? "accepted" : "declined", reviewed_by_id: staff.user_id, reviewed_by_name: staff.full_name, reviewed_at: nowIso(), review_note: data.note } },
    );
    if (!changed(mine)) throw new AccessError("Someone has already dealt with this.", "REFUSED", 409);

    if (data.accept && row.kind === "allergy") {
      const allergy = await db.Allergy.create({ tenant_id: staff.tenant_id, patient_id: patient.id, ...data.allergy, substance_code: "", nka: false, note: `Reported in the patient portal by ${row.submitted_by_name}. ${data.note}`.trim(), recorded_by_id: staff.user_id, recorded_by_name: staff.full_name, recorded_at: nowIso() });
      await db.PatientSubmission.update(row.id, { allergy_id: allergy.id });
    }
    if (data.accept && row.kind === "document") {
      const document = await db.ClinicalDocument.create({
        tenant_id: staff.tenant_id,
        patient_id: patient.id,
        encounter_id: "",
        title: row.text,
        doc_type: "result_scan",
        file_uri: row.file_uri,
        file_name: row.text,
        mime: row.mime,
        size_bytes: row.size_bytes,
        note: `Sent by ${row.submitted_by_name} in the patient portal. Reviewed by ${staff.full_name}. ${data.note}`.trim(),
        uploaded_by_id: staff.user_id,
        uploaded_by_name: staff.full_name,
        uploaded_at: nowIso(),
      });
      await db.PatientSubmission.update(row.id, { document_id: document.id });
    }
    await writeAudit(db, staff, { action: data.accept ? "approve" : "reject", resourceType: "PatientSubmission", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "patient portal", detail: `${row.kind.replace(/_/g, " ")} ${data.accept ? "accepted" : "declined"}. ${data.note}` });
    await sendToPatient(db, { tenant_id: staff.tenant_id, patient_id: patient.id }, { category: "service", kind: "submission_reviewed", text: `The hospital has looked at what you sent. Open ${row.kind === "document" ? "Documents" : "your profile"} to see it.`, clinical: row.kind === "document" });
    return { ok: true };
  });

// Opens the file a patient sent, for the person reviewing it.
export const openSubmissionFile = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const row = await db.PatientSubmission.get(data.id);
    if (row.tenant_id !== staff.tenant_id || row.kind !== "document") throw notFound("File");
    const { patient } = await loadPatient(db, staff, row.patient_id);
    const url = await signedFileUrl(row.file_uri);
    await writeAudit(db, staff, { action: "read", resourceType: "PatientSubmission", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "patient portal", detail: `Opened a file the patient sent: ${row.text}` });
    return { url };
  });

// ---------------------------------------------------------------------------
// Online booking rules
// ---------------------------------------------------------------------------

export const getBookingRules = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    const [rows, sessions, clinics] = await Promise.all([
      db.BookingSetting.filter({ tenant_id: staff.tenant_id }, { sort: "created_date", limit: 1 }),
      db.DoctorSchedule.filter({ tenant_id: staff.tenant_id, status: "active" }, { sort: "weekday", limit: 300 }),
      db.Clinic.filter({ tenant_id: staff.tenant_id }, { limit: 100 }),
    ]);
    const names = Object.fromEntries(asList(clinics).map((c) => [c.id, c.name]));
    return {
      rules: { ...BOOKING_DEFAULT, ...asList(rows)[0] },
      sessions: asList(sessions).map((s) => ({ id: s.id, clinic: names[s.clinic_id] || "Clinic", clinician: s.clinician_name || "Clinician", weekday: s.weekday, start: s.start_time, end: s.end_time, online: !!s.online })),
    };
  });

async function writeRules(db, staff, patch) {
  const row = asList(await db.BookingSetting.filter({ tenant_id: staff.tenant_id }, { sort: "created_date", limit: 1 }))[0];
  const next = { ...patch, updated_by_name: staff.full_name };
  if (row) await db.BookingSetting.update(row.id, next);
  else await db.BookingSetting.create({ tenant_id: staff.tenant_id, ...BOOKING_DEFAULT, ...next });
  forget(`booking-setting:${staff.tenant_id}`);
}

export const saveBookingRules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      online: z.boolean(),
      days_ahead: z.number().int().min(1).max(90),
      notice_hours: z.number().int().min(0).max(168),
      payment_rule: z.enum(["none", "deposit", "hmo_check"]),
      deposit_kobo: z.number().int().min(0).max(100_000_000),
      hold_minutes: z.number().int().min(10).max(1440),
      cancel_hours: z.number().int().min(0).max(168),
      cancel_policy: z.string().trim().max(600),
      offer_minutes: z.number().int().min(10).max(240),
      checkin_minutes: z.number().int().min(10).max(240),
      directions: z.string().trim().max(400),
      session_ids: z.array(id).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    if (data.payment_rule === "deposit" && data.deposit_kobo < 1) throw new AccessError("Enter the deposit amount.", "REFUSED", 400);
    if (data.online && !data.cancel_policy) throw new AccessError("Write your late cancellation policy. Patients see it before they cancel.", "REFUSED", 400);
    const { session_ids: open, ...rules } = data;
    await writeRules(db, staff, rules);
    const own = { tenant_id: staff.tenant_id, status: "active" };
    await db.DoctorSchedule.updateMany({ ...own, id: { $in: open }, online: { $ne: true } }, { $set: { online: true } });
    await db.DoctorSchedule.updateMany({ ...own, id: { $nin: open }, online: true }, { $set: { online: false } });
    forget(`online-sessions:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "BookingSetting", purpose: "configuration", detail: `Online booking ${data.online ? "on" : "off"}, ${open.length} sessions released` });
    return { ok: true };
  });

// Replacing the code stops every printed or photographed copy of the old one.
export const newEntranceCode = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    await writeRules(db, staff, { entrance_token: newToken() });
    await writeAudit(db, staff, { action: "settings_update", resourceType: "BookingSetting", purpose: "configuration", detail: "New entrance check-in code" });
    return { ok: true };
  });
