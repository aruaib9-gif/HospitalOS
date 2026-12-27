import "server-only";
// Documents the hospital has shared, and papers sent in.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { DOCUMENT_KINDS, documentValid } from "@/lib/portal/documentCore";
import { documentPdf, patientMark } from "@/server/portal/pdf";
import { privacyRules } from "@/lib/portal/portalCore";
import { auditPortal, nowIso, requireFresh, today } from "@/server/portal/portal";
import { facility, openFull, privateContext } from "@/server/portal/record";
import { checkUpload } from "@/server/portal/upload";

const id = z.string().min(1).max(60);
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function sharedDocuments({ portal, db, person, own }, query = {}) {
  const [context, rows] = await Promise.all([privateContext(portal, person), db.PatientDocument.filter({ ...own, status: "signed", shared: true, ...query }, { sort: "-signed_at", limit: 100 })]);
  const rules = privacyRules(person, { ...context.raw, orders: [] }, context.view);
  return {
    rules,
    docs: asList(rows)
      .filter((d) => !(rules.parentGate && (rules.listUnknown || rules.visitPrivate(d.encounter_id))))
      .map((d) => ({ ...d, locked: rules.visitPrivate(d.encounter_id) && !rules.opensSensitive })),
  };
}

export const getDocuments = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId);
    const [{ rules, docs }, sent] = await Promise.all([sharedDocuments(opened), opened.db.PatientSubmission.filter({ ...opened.own, kind: "document" }, { sort: "-submitted_at", limit: 20 })]);
    await auditPortal(opened.portal, opened.person, { action: "read", resourceType: "PatientDocument", detail: `Opened documents (${docs.length})` });
    return {
      fresh: opened.portal.fresh,
      documents: docs.map((d) => (d.locked ? { id: d.id, name: "Private document", locked: rules.lock } : { id: d.id, name: DOCUMENT_KINDS[d.kind], at: d.signed_at, by: d.signed_by_name, until: d.valid_to || "", expired: !documentValid(d, today()) })),
      sent: asList(sent).map((s) => ({ id: s.id, name: s.text, at: s.submitted_at, status: s.status, note: s.status === "declined" ? s.review_note : "" })),
      notes: rules.parentGate ? ["Some services for young people are private and are not shown here."] : [],
    };
  });

export const downloadDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, documentId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId, { live: true });
    const { portal, db, person } = opened;
    requireFresh(portal);
    const doc = (await sharedDocuments(opened, { id: data.documentId })).docs[0];
    if (!doc) throw notFound("Document");
    if (doc.locked) refuse("Private documents are hidden for a short time because your sign-in changed. Call the hospital if you need it now.");
    const pdf = await documentPdf({ facility: await facility(db, person.tenant_id), doc, patient: person, mark: patientMark(person.name) });
    await auditPortal(portal, person, { action: "export", resourceType: "PatientDocument", resourceId: doc.id, detail: `Downloaded: ${DOCUMENT_KINDS[doc.kind]}` });
    return { name: `${doc.kind.replace(/_/g, "-")}.pdf`, pdf };
  });

export const sendDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, fileUri: z.string().min(3).max(600), title: z.string().trim().min(2).max(120) }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, own } = await openFull(context, data.patientId, { live: true });
    if ((await db.PatientSubmission.count({ ...own, status: "submitted" })) >= 10) refuse("The hospital is still looking at what you sent. Please call if it is urgent.");
    if (await db.PatientSubmission.count({ file_uri: data.fileUri })) refuse("You have already sent this file.");
    const { mime, size } = await checkUpload(data.fileUri, { userId: portal.user.id, tenantId: person.tenant_id });
    const row = await db.PatientSubmission.create({ ...own, kind: "document", text: data.title, file_uri: data.fileUri, mime, size_bytes: size, status: "submitted", submitted_by_id: portal.user.id, submitted_by_name: portal.account.display_name, submitted_by_relation: person.relation, submitted_at: nowIso() });
    await auditPortal(portal, person, { action: "create", resourceType: "PatientSubmission", resourceId: row.id, detail: `Sent a document for review: ${data.title}` });
    return { ok: true };
  });
