import "server-only";
// Staff side: the results waiting for a clinician, and releasing them.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadPatient, notFound, writeAudit } from "@/server/hospital/access";
import { careRelationship } from "@/server/hospital/consult-rules";
import { isDirector, isDoctor, visiblePatients } from "@/server/portal/desk";
import { changed, nameOf, nowIso } from "@/server/portal/portal";
import { releaseEntity, tellReleased } from "@/server/portal/release";
import { daysHeld } from "@/lib/portal/releaseCore";

const id = z.string().min(1).max(60);

const shape = (row, patient, detail) => ({
  id: row.id,
  source: row.source,
  order_id: row.order_id,
  name: row.name,
  version: row.version,
  status: row.status,
  reasons: row.reasons || [],
  visit_date: row.visit_date,
  days: row.held_at ? daysHeld(row, Date.now()) : 0,
  reminded: !!row.reminded_at,
  escalated: !!row.escalated_at,
  correcting: !!row.was_seen,
  clinician: row.clinician_name,
  patient_id: row.patient_id,
  patient: patient ? nameOf(patient) : "",
  mrn: patient?.mrn || "",
  detail,
});

export const listHeldResults = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "note.sign" });
    const mine = isDirector(staff) ? {} : { $or: [{ clinician_id: staff.user_id }, { escalated_to_ids: staff.user_id }] };
    const rows = asList(await db.ResultRelease.filter({ tenant_id: staff.tenant_id, status: "held", ...mine }, { sort: "held_at", limit: 100 }));
    const patients = await visiblePatients(db, staff, actor, rows.map((r) => r.patient_id));
    const open = rows.filter((r) => patients[r.patient_id]);
    const idsOf = (source) => open.filter((r) => r.source === source).map((r) => r.order_id);
    const [labs, scans] = await Promise.all([
      idsOf("lab").length ? db.LabOrder.filter({ tenant_id: staff.tenant_id, id: { $in: idsOf("lab") } }, { limit: 100 }) : [],
      idsOf("imaging").length ? db.RadiologyReport.filter({ tenant_id: staff.tenant_id, order_id: { $in: idsOf("imaging") }, status: "final" }, { limit: 100 }) : [],
    ]);
    const detail = new Map([
      ...asList(labs).map((o) => [o.id, { value: `${o.result_value || ""} ${o.result_unit || ""}`.trim(), range: o.reference_range || "", flag: o.result_flag || "", comment: o.result_comment || "" }]),
      ...asList(scans).map((r) => [r.order_id, { impression: r.impression || "" }]),
    ]);
    await writeAudit(db, staff, { action: "read", resourceType: "ResultRelease", purpose: "patient portal", detail: `Opened the list of results to release (${open.length})` });
    return { hidden: rows.length - open.length, items: open.map((r) => shape(r, patients[r.patient_id], detail.get(r.order_id) || {})) };
  });

// The responsible clinician, the head it was passed to, the medical director,
// or a clinician who has seen this patient.
async function mayRelease(db, staff, row, patient) {
  if (isDirector(staff) || row.clinician_id === staff.user_id || (row.escalated_to_ids || []).includes(staff.user_id)) return true;
  return isDoctor(staff) && (await careRelationship(db, staff, patient, null)).ok;
}

export const getReleaseState = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ orderId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.sign" });
    const row = asList(await db.ResultRelease.filter({ tenant_id: staff.tenant_id, order_id: data.orderId }, { sort: "created_date", limit: 1 }))[0];
    if (!row) return { row: null };
    const { patient } = await loadPatient(db, staff, row.patient_id);
    return { row: { ...shape(row, patient, null), how: row.how, note: row.note, by: row.released_by_name, at: row.released_at || "", visible_at: row.visible_at }, allowed: row.status === "held" && (await mayRelease(db, staff, row, patient)) };
  });

export const releaseToPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id, version: z.number(), how: z.enum(["clinician", "discussed"]), note: z.string().trim().max(1000), summary: z.string().trim().max(1500) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.sign" });
    const row = await db.ResultRelease.get(data.id).catch((error) => {
      if (error?.status === 404) return null;
      throw error;
    });
    if (!row || row.tenant_id !== staff.tenant_id) throw notFound("Result");
    const { patient } = await loadPatient(db, staff, row.patient_id);
    if (!(await mayRelease(db, staff, row, patient))) throw new AccessError("Only the doctor responsible for this result can release it.", "ROLE_DENIED");
    const order = await db[releaseEntity[row.source]].get(row.order_id);
    if (order.status !== "released" || order.entered_in_error) throw new AccessError("This result is no longer final.", "BAD_STATE", 409);

    const fields = { status: "released", how: data.how, note: data.note, summary: row.source === "imaging" ? data.summary : "", released_by_id: staff.user_id, released_by_name: staff.full_name, released_at: nowIso(), visible_at: nowIso() };
    // The version ties the release to the value that was on the clinician's screen.
    if (!changed(await db.ResultRelease.updateMany({ id: row.id, status: "held", version: data.version }, { $set: fields }))) {
      throw new AccessError("This result has changed or was already released. Refresh the page and check it again.", "BAD_STATE", 409);
    }
    await writeAudit(db, staff, {
      action: "result_release",
      resourceType: "ResultRelease",
      resourceId: row.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "patient portal",
      detail: `${row.name} v${row.version} ${data.how === "discussed" ? "discussed with the patient and shown" : "released to the patient"}${data.note ? ", with a note" : ""}`,
    });
    await tellReleased(db, row);
    return { ok: true };
  });
