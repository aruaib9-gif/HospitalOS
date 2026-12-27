import "server-only";
// Corrections to clinical facts, decided by the responsible clinician, and
// where the outcome is read beside the record.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadPatient, notFound } from "@/server/hospital/access";
import { licenceState } from "@/server/hospital/consult-rules";
import { formatDateTime } from "@/lib/hospital/format";
import { assertLicensed } from "@/server/hospital/workforce";
import { noteText } from "@/lib/portal/copyCore";
import { visiblePatients } from "@/server/portal/desk";
import { nameOf } from "@/server/portal/portal";
import { decideCorrection, loadRequest } from "@/server/portal/request";
import { senderLine } from "@/lib/portal/serviceCore";

const id = z.string().min(1).max(60);

export const listCorrections = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "emr.write" });
    const rows = asList(await db.DataRequest.filter({ tenant_id: staff.tenant_id, clinician_id: staff.user_id, status: "with_clinician" }, { sort: "due_on", limit: 50 }));
    const visible = await visiblePatients(db, staff, actor, rows.map((r) => r.patient_id));
    return {
      hidden: rows.filter((r) => !visible[r.patient_id]).length,
      items: rows
        .filter((r) => visible[r.patient_id])
        .map((r) => ({ id: r.id, reference: r.reference, about: r.target_label, text: r.details, due_on: r.due_on, patient_id: r.patient_id, mrn: visible[r.patient_id].mrn, who: senderLine(r.submitted_by_name, r.submitted_by_relation, nameOf(visible[r.patient_id])) })),
    };
  });

// The entries a correction can be attached to, with the words they hold now.
async function recordsFor(db, row) {
  const own = { tenant_id: row.tenant_id, patient_id: row.patient_id };
  const visit = row.target === "visit" ? { encounter_id: row.target_id } : {};
  const [notes, diagnoses, allergies] = await Promise.all([
    row.target === "allergy" ? [] : db.ClinicalNote.filter({ ...own, ...visit, status: "signed" }, { sort: "-signed_at", limit: 40 }),
    row.target === "allergy" ? [] : db.Diagnosis.filter({ ...own, ...visit, status: { $ne: "entered_in_error" } }, { sort: "-recorded_at", limit: 40 }),
    row.target === "visit" ? [] : db.Allergy.filter({ ...own, ...(row.target === "allergy" ? { id: row.target_id } : {}) }, { limit: 40 }),
  ]);
  return [
    ...asList(notes).map((n) => ({ type: "note", id: n.id, encounter_id: n.encounter_id, label: `Note by ${n.author_name}, ${formatDateTime(n.signed_at)}`, original: noteText(n) })),
    ...asList(diagnoses).map((d) => ({ type: "diagnosis", id: d.id, encounter_id: d.encounter_id, label: `Diagnosis: ${d.display}`, original: [d.display, d.code, d.type].filter(Boolean).join(", ") })),
    ...asList(allergies).map((a) => ({ type: "allergy", id: a.id, encounter_id: "", label: `Allergy: ${a.nka ? "none known" : a.substance}`, original: [a.nka ? "No known allergies" : a.substance, a.reaction, a.severity].filter(Boolean).join(", ") })),
  ];
}

async function openMine(context, requestId, action) {
  const db = context.db;
  const { staff } = await authorize(db, context.user, { action });
  const { row } = await loadRequest(db, staff, { branchIds: null }, requestId, { clinician_id: staff.user_id, status: "with_clinician" });
  const { patient } = await loadPatient(db, staff, row.patient_id);
  return { db, staff, row, patient };
}

export const getCorrectionRecords = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ requestId: id }))
  .handler(async ({ data, context }) => {
    const { db, row } = await openMine(context, data.requestId, "emr.write");
    return (await recordsFor(db, row)).map(({ type, id: recordId, label, original }) => ({ key: `${type}:${recordId}`, label, original }));
  });

export const decideMyCorrection = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ requestId: id, accept: z.boolean(), record: z.string().max(80), original: z.string().trim().max(2000), corrected: z.string().trim().max(4000), reason: z.string().trim().min(10, "Give a reason the patient will understand.").max(2000) }))
  .handler(async ({ data, context }) => {
    const { db, staff, row, patient } = await openMine(context, data.requestId, "note.amend");
    await assertLicensed(db, staff, "amending a record");
    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");
    // What the record said is copied here from the record, not from the screen.
    const chosen = data.record ? (await recordsFor(db, row)).find((r) => `${r.type}:${r.id}` === data.record) : null;
    if (data.record && !chosen) throw notFound("Record");
    if (data.accept && data.corrected.length < 2) throw new AccessError("Write what it should say.", "REFUSED", 400);
    if (data.accept && !chosen && data.original.length < 2) throw new AccessError("Choose the record, or write what it says now.", "REFUSED", 400);
    await decideCorrection(db, staff, row, patient, { accept: data.accept, record: chosen || { type: "other", label: row.target_label, original: data.original }, corrected: data.corrected, reason: data.reason });
    return { ok: true };
  });

// Shown with the chart and the visit, so nobody reads the old words alone.
export const listAmendments = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, encounterId: z.string().max(60) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.view" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    const rows = asList(await db.RecordAmendment.filter({ tenant_id: staff.tenant_id, patient_id: patient.id, ...(data.encounterId ? { encounter_id: { $in: [data.encounterId, ""] } } : {}) }, { sort: "-at", limit: 50 }));
    return rows.map((a) => ({ id: a.id, kind: a.kind, about: a.record_label, original: a.original, corrected: a.corrected, reason: a.reason, statement: a.statement, statement_by: a.statement_by, by: a.decided_by_name, at: a.at }));
  });
