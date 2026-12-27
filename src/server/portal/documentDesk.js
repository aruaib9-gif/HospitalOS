import "server-only";
// Staff side: write, sign, share and cancel the documents patients are given.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadEncounter, notFound, writeAudit } from "@/server/hospital/access";
import { careRelationship, licenceState } from "@/server/hospital/consult-rules";
import { newToken } from "@/server/hospital/flow";
import { assertLicensed } from "@/server/hospital/workforce";
import { CERTIFICATES, DOCUMENT_KINDS } from "@/lib/portal/documentCore";
import { isDoctor } from "@/server/portal/desk";
import { sendToPatient } from "@/server/portal/message";
import { documentPdf } from "@/server/portal/pdf";
import { changed, nameOf, nowIso } from "@/server/portal/portal";
import { facility } from "@/server/portal/record";

const id = z.string().min(1).max(60);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal(""));

async function open(context, encounterId, action = "note.draft") {
  const db = context.db;
  const { staff } = await authorize(db, context.user, { action });
  const { encounter, patient } = await loadEncounter(db, staff, encounterId);
  if (!(await careRelationship(db, staff, patient, encounter)).ok) throw new AccessError("Only a clinician caring for this patient can do this.", "ROLE_DENIED");
  return { db, staff, encounter, patient };
}

async function openDocument(context, documentId, action) {
  const doc = await context.db.PatientDocument.get(documentId).catch((error) => {
    if (error?.status === 404) return null;
    throw error;
  });
  if (!doc) throw notFound("Document");
  return { doc, ...(await open(context, doc.encounter_id, action)) };
}

const audit = (db, staff, doc, patient, action, detail) => writeAudit(db, staff, { action, resourceType: "PatientDocument", resourceId: doc.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "clinical documentation", detail: `${DOCUMENT_KINDS[doc.kind]}: ${detail}` });

export const listPatientDocuments = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ encounterId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, encounter } = await open(context, data.encounterId);
    const rows = asList(await db.PatientDocument.filter({ tenant_id: staff.tenant_id, encounter_id: encounter.id }, { sort: "-created_date", limit: 50 }));
    return { can_sign: isDoctor(staff), items: rows.map(({ id: docId, kind, body, valid_from: from, valid_to: to, status, shared, signed_by_name: signedBy, signed_at: at, revoked_reason: why }) => ({ id: docId, kind, body, valid_from: from || "", valid_to: to || "", status, shared: !!shared, signed_by: signedBy || "", at: at || "", why: why || "" })) };
  });

export const savePatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ encounterId: id, documentId: id.optional(), kind: z.enum(Object.keys(DOCUMENT_KINDS)), body: z.string().trim().min(10).max(12000), valid_from: date, valid_to: date }))
  .handler(async ({ data, context }) => {
    const { db, staff, encounter, patient } = await open(context, data.encounterId);
    const { encounterId, documentId, ...fields } = data;
    if (CERTIFICATES.includes(fields.kind) && !fields.valid_to) throw new AccessError("A certificate needs an end date.", "REFUSED", 400);
    if (fields.valid_from && fields.valid_to && fields.valid_to < fields.valid_from) throw new AccessError("The end date is before the start date.", "REFUSED", 400);
    if (documentId) {
      if (!changed(await db.PatientDocument.updateMany({ id: documentId, tenant_id: staff.tenant_id, encounter_id: encounter.id, status: "draft" }, { $set: fields }))) throw new AccessError("A signed document cannot be edited. Cancel it and write a new one.", "SIGNED_IMMUTABLE", 409);
      return { id: documentId };
    }
    const doc = await db.PatientDocument.create({ tenant_id: staff.tenant_id, branch_id: encounter.branch_id || "", patient_id: patient.id, encounter_id: encounter.id, ...fields, status: "draft", shared: false, author_id: staff.user_id, author_name: staff.full_name });
    await audit(db, staff, doc, patient, "create", "draft written");
    return { id: doc.id };
  });

export const deletePatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, doc, patient } = await openDocument(context, data.documentId, "note.draft");
    if (doc.status !== "draft") throw new AccessError("A signed document is kept. Cancel it instead.", "SIGNED_IMMUTABLE", 409);
    await db.PatientDocument.delete(doc.id);
    await audit(db, staff, doc, patient, "update", "draft deleted");
    return { ok: true };
  });

export const signPatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: id, body: z.string().max(12000) }))
  .handler(async ({ data, context }) => {
    const { db, staff, doc, patient } = await openDocument(context, data.documentId, "note.sign");
    if (!isDoctor(staff)) throw new AccessError("A doctor signs these documents.", "ROLE_DENIED");
    await assertLicensed(db, staff, "signing a document");
    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_INVALID");
    // The words signed are the words that were on the screen.
    const fields = { status: "signed", signed_by_id: staff.user_id, signed_by_name: staff.full_name, signed_by_licence: staff.licence_number || "", signed_at: nowIso(), token: CERTIFICATES.includes(doc.kind) ? newToken() : "" };
    if (!changed(await db.PatientDocument.updateMany({ id: doc.id, status: "draft", body: data.body }, { $set: fields }))) throw new AccessError("The draft has changed. Read it again before you sign.", "BAD_STATE", 409);
    await audit(db, staff, doc, patient, "sign", "signed");
    return { ok: true };
  });

export const sharePatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: id, shared: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { db, staff, doc, patient } = await openDocument(context, data.documentId, "note.sign");
    if (doc.status !== "signed") throw new AccessError("Sign it before you share it.", "BAD_STATE", 400);
    if (!!doc.shared === data.shared) return { ok: true };
    await db.PatientDocument.update(doc.id, { shared: data.shared, shared_at: data.shared ? nowIso() : "" });
    await audit(db, staff, doc, patient, "update", data.shared ? "shared with the patient" : "no longer shared with the patient");
    if (data.shared) await sendToPatient(db, doc, { category: "service", kind: "new_document", text: "You have a new document. Log in and open Documents to view it.", clinical: true });
    return { ok: true };
  });

export const revokePatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: id, reason: z.string().trim().min(5).max(300) }))
  .handler(async ({ data, context }) => {
    const { db, staff, doc, patient } = await openDocument(context, data.documentId, "note.sign");
    if (!changed(await db.PatientDocument.updateMany({ id: doc.id, status: "signed" }, { $set: { status: "revoked", shared: false, revoked_at: nowIso(), revoked_by_name: staff.full_name, revoked_reason: data.reason } }))) throw new AccessError("Only a signed document can be cancelled.", "BAD_STATE", 409);
    await audit(db, staff, doc, patient, "amend", `cancelled. ${data.reason}`);
    return { ok: true };
  });

// The hospital's own copy, to print and hand over.
export const printPatientDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, doc, patient } = await openDocument(context, data.documentId, "note.draft");
    if (doc.status !== "signed") throw new AccessError("Only a signed document can be printed.", "BAD_STATE", 400);
    const pdf = await documentPdf({ facility: await facility(db, staff.tenant_id), doc, patient: { name: nameOf(patient), mrn: patient.mrn, birth_date: patient.birth_date } });
    await audit(db, staff, doc, patient, "print", "printed");
    return { name: `${doc.kind.replace(/_/g, "-")}.pdf`, pdf };
  });
