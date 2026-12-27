import "server-only";
// After-visit feedback and complaints, from the patient's side.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { clinicHidden } from "@/lib/portal/portalCore";
import { auditPortal, changed, loadPortal, nowIso, portalSetting, requirePerson, today } from "@/server/portal/portal";
import { COMPLAINT_OWNERS, holidaysOf, mailStaffSoon, newReference, ownerFor, serviceSetting, tellWriter, writerOf } from "@/server/portal/service";
import { COMPLAINT_ABOUT, days, workingDue } from "@/lib/portal/serviceCore";
import { checkUploads } from "@/server/portal/upload";

const id = z.string().min(1).max(60);
const ASK_DAYS = 30;
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified) throw notFound("Record");
  return { portal, db: portal.db, person, own: { tenant_id: person.tenant_id, patient_id: person.id } };
}

async function waitingSurveys({ db, person, own }, query = {}) {
  const since = new Date(Date.now() - ASK_DAYS * 86_400_000).toISOString();
  const [rows, setting] = await Promise.all([db.VisitFeedback.filter({ ...own, status: "asked", asked_at: { $gte: since }, ...query }, { sort: "-asked_at", limit: 10 }), portalSetting(db, person.tenant_id)]);
  return asList(rows).filter((s) => !clinicHidden(person.relation, person.birth_date, s.clinic_id, today(), setting));
}

export const getFeedback = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId);
    const surveys = await waitingSurveys(opened);
    await auditPortal(opened.portal, opened.person, { action: "read", resourceType: "VisitFeedback", detail: "Opened feedback" });
    return { surveys: surveys.map((s) => ({ id: s.id, clinic: s.clinic_name, day: s.visit_date })) };
  });

// An anonymous answer is stored with no patient, visit, day or author. The
// survey only remembers that it was answered.
export const answerSurvey = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, surveyId: id, rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1500), anonymous: z.boolean() }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person } = opened;
    const survey = (await waitingSurveys(opened, { id: data.surveyId }))[0];
    if (!survey) throw notFound("Survey");
    const answer = data.anonymous ? { status: "anonymous" } : { status: "answered", rating: data.rating, comment: data.comment, answered_by_name: portal.account.display_name, answered_on: today() };
    if (!changed(await db.VisitFeedback.updateMany({ id: survey.id, status: "asked" }, { $set: answer }))) refuse("This has already been answered. Thank you.");
    if (data.anonymous) await db.AnonymousFeedback.create({ tenant_id: person.tenant_id, clinic_name: survey.clinic_name, month: survey.visit_date.slice(0, 7), rating: data.rating, comment: data.comment });
    await auditPortal(portal, person, { action: "create", resourceType: "VisitFeedback", resourceId: survey.id, detail: data.anonymous ? "Answered a visit survey anonymously" : "Answered a visit survey" });
    return { ok: true };
  });

export const getComplaints = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, own } = await open(context, data.patientId);
    const [rows, setting] = await Promise.all([
      // Only the person who complained: a complaint may be about anyone, a carer included.
      db.Complaint.filter({ ...own, submitted_by_id: portal.user.id }, { sort: "-submitted_at", limit: 50 }),
      serviceSetting(db, person.tenant_id),
    ]);
    await auditPortal(portal, person, { action: "read", resourceType: "Complaint", detail: "Opened complaints" });
    return {
      promise: `We confirm we have it within ${days(setting.ack_days)} and answer within ${days(setting.complaint_days)}.`,
      items: asList(rows).map((c) => ({ id: c.id, reference: c.reference, about: COMPLAINT_ABOUT[c.category], text: c.description, file: c.file?.name || "", status: c.status, at: c.submitted_at, due_at: ["responded", "closed"].includes(c.status) ? "" : c.due_at, response: c.response || "", history: c.history || [] })),
    };
  });

export const sendComplaint = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: id,
      category: z.enum(Object.keys(COMPLAINT_ABOUT)),
      description: z.string().trim().min(10, "Tell us a little more.").max(4000),
      files: z.array(z.object({ uri: z.string().min(3).max(600), name: z.string().trim().min(1).max(200) })).max(1),
    }),
  )
  .handler(async ({ data, context }) => {
    const { portal, db, person, own } = await open(context, data.patientId, { live: true });
    if ((await db.Complaint.count({ submitted_by_id: portal.user.id, status: { $in: ["received", "investigating"] } })) >= 10) refuse("We are still working on your other complaints. Please call the hospital.");
    const [setting, holidays] = await Promise.all([serviceSetting(db, person.tenant_id), holidaysOf(db, person.tenant_id)]);
    const [[file], owner] = await Promise.all([checkUploads(data.files, { userId: portal.user.id, tenantId: person.tenant_id }), ownerFor(db, person.tenant_id, setting.complaint_owner_id, COMPLAINT_OWNERS)]);
    const at = nowIso();
    const reference = newReference("C");
    const row = await db.Complaint.create({
      ...own,
      reference,
      category: data.category,
      description: data.description,
      ...(file ? { file } : {}),
      status: "received",
      submitted_by_id: portal.user.id,
      submitted_by_name: portal.account.display_name,
      submitted_by_relation: person.relation,
      submitted_at: at,
      owner_id: owner.id,
      owner_name: owner.name,
      ack_due_at: workingDue(at, setting.ack_days, holidays),
      due_at: workingDue(at, setting.complaint_days, holidays),
      history: [{ at, status: "received", text: `We have your complaint. Your reference is ${reference}.` }],
    });
    await auditPortal(portal, person, { action: "create", resourceType: "Complaint", resourceId: row.id, detail: `Complaint ${reference}` });
    await tellWriter(db, writerOf(row), { kind: "complaint_received", text: `We have your complaint. Your reference is ${reference}.` });
    mailStaffSoon(db, person.tenant_id, [owner.id], { headline: "New complaint", message: `Complaint ${reference} is yours to handle. Please acknowledge it within ${days(setting.ack_days)}.`, path: `/complaints/${row.id}` });
    return { reference };
  });
