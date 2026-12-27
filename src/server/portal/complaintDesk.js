import "server-only";
// The complaints register and what patients said after their visits.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, notFound, writeAudit } from "@/server/hospital/access";
import { changed, nameOf, nowIso } from "@/server/portal/portal";
import { COMPLAINT_OWNERS, holdersOf, mailStaffSoon, tellWriter, writerOf } from "@/server/portal/service";
import { OUTCOMES, senderLine } from "@/lib/portal/serviceCore";
import { openLink } from "@/server/portal/upload";

const id = z.string().min(1).max(60);
const PAGE = 40;
const refuse = (message, status = 400) => {
  throw new AccessError(message, "REFUSED", status);
};

export const listComplaints = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ status: z.enum(["open", "received", "investigating", "responded", "closed"]), mine: z.boolean(), cursor: z.string().max(500).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "complaint.manage" });
    const open = { $in: ["received", "investigating"] };
    const query = { tenant_id: staff.tenant_id, status: data.status === "open" ? open : data.status, ...(data.mine ? { owner_id: staff.user_id } : {}) };
    const [page, late] = await Promise.all([
      db.Complaint.page(query, { sort: ["open", "received", "investigating"].includes(data.status) ? "due_at" : "-submitted_at", limit: PAGE, ...(data.cursor ? { cursor: data.cursor } : {}) }),
      db.Complaint.count({ tenant_id: staff.tenant_id, status: open, due_at: { $lte: nowIso() } }),
    ]);
    const patients = Object.fromEntries((page.items.length ? asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: [...new Set(page.items.map((c) => c.patient_id))] } }, { limit: 100 })) : []).map((p) => [p.id, p]));
    await writeAudit(db, staff, { action: "read", resourceType: "Complaint", purpose: "complaint handling", detail: "Opened the complaints register" });
    return {
      late,
      next: page.has_more ? page.next_cursor : "",
      items: page.items.map((c) => ({
        id: c.id,
        reference: c.reference,
        category: c.category,
        status: c.status,
        who: senderLine(c.submitted_by_name, c.submitted_by_relation, nameOf(patients[c.patient_id])),
        owner: c.owner_name,
        at: c.submitted_at,
        due_at: c.acknowledged_at ? c.due_at : c.ack_due_at,
        acknowledged: !!c.acknowledged_at,
        incident: !!c.incident,
      })),
    };
  });

async function openRow(context, complaintId) {
  const db = context.db;
  const { staff } = await authorize(db, context.user, { action: "complaint.manage" });
  const row = asList(await db.Complaint.filter({ tenant_id: staff.tenant_id, id: complaintId }, { limit: 1 }))[0];
  if (!row) throw notFound("Complaint");
  const patient = await db.Patient.get(row.patient_id);
  const audit = (action, detail) => writeAudit(db, staff, { action, resourceType: "Complaint", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "complaint handling", detail: `${row.reference}: ${detail}` });
  return { db, staff, row, patient, audit };
}

export const getComplaint = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ complaintId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, row, patient, audit } = await openRow(context, data.complaintId);
    await audit("read", "opened");
    const owners = (await Promise.all([...COMPLAINT_OWNERS, "head_of_nursing"].map((role) => holdersOf(db, staff.tenant_id, role)))).flat();
    const { file, submitted_by_id: writer, tenant_id: tenant, ...rest } = row;
    return {
      ...rest,
      file: file?.name || "",
      who: senderLine(row.submitted_by_name, row.submitted_by_relation, nameOf(patient)),
      mrn: patient.mrn,
      owners: [...new Map(owners.map((o) => [o.user_id, { id: o.user_id, name: o.full_name }])).values()],
    };
  });

export const openComplaintFile = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ complaintId: id }))
  .handler(async ({ data, context }) => {
    const { db, row, audit } = await openRow(context, data.complaintId);
    if (!row.file?.uri) throw notFound("File");
    await audit("read", "opened the attachment");
    return openLink(row.file);
  });

const text = z.string().trim().min(10, "Write at least a sentence.").max(4000);

export const updateComplaint = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.discriminatedUnion("step", [
      z.object({ complaintId: id, step: z.literal("acknowledge") }),
      z.object({ complaintId: id, step: z.literal("respond"), response: text, outcome: z.enum(Object.keys(OUTCOMES)), learning: z.string().trim().max(2000) }),
      z.object({ complaintId: id, step: z.literal("close") }),
      z.object({ complaintId: id, step: z.literal("owner"), ownerId: id }),
      z.object({ complaintId: id, step: z.literal("incident"), incident: z.boolean(), reference: z.string().trim().max(60) }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const { db, staff, row, audit } = await openRow(context, data.complaintId);
    const at = nowIso();
    const move = async (from, status, set, note) => {
      const mine = await db.Complaint.updateMany({ id: row.id, status: { $in: from } }, { $set: { ...set, status }, $push: { history: { at, status, text: note } } });
      if (!changed(mine)) refuse("Someone has already moved this on. Refresh the page.", 409);
      await audit("update", note);
      await tellWriter(db, writerOf(row), { kind: "complaint_update", text: `${note} Reference ${row.reference}. Open Complaints to see it.` });
    };

    if (data.step === "acknowledge") {
      const first = row.acknowledged_at ? {} : { acknowledged_at: at, acknowledged_by_name: staff.full_name };
      await move(["received"], "investigating", first, `${staff.full_name} has read your complaint and is looking into it.`);
    } else if (data.step === "respond") {
      const first = row.acknowledged_at ? {} : { acknowledged_at: at, acknowledged_by_name: staff.full_name };
      await move(["received", "investigating"], "responded", { ...first, response: data.response, outcome: data.outcome, learning: data.learning }, "We have answered your complaint.");
    } else if (data.step === "close") {
      await move(["responded"], "closed", {}, "Your complaint is closed. You can send a new one at any time.");
    } else if (data.step === "owner") {
      const owners = (await Promise.all([...COMPLAINT_OWNERS, "head_of_nursing"].map((role) => holdersOf(db, staff.tenant_id, role)))).flat();
      const owner = owners.find((o) => o.user_id === data.ownerId);
      if (!owner) refuse("That person cannot handle complaints.");
      await db.Complaint.update(row.id, { owner_id: owner.user_id, owner_name: owner.full_name });
      await audit("update", `given to ${owner.full_name}`);
      if (owner.user_id !== staff.user_id) mailStaffSoon(db, staff.tenant_id, [owner.user_id], { headline: "A complaint for you", message: `Complaint ${row.reference} is now yours to handle.`, path: `/complaints/${row.id}` });
    } else {
      await db.Complaint.update(row.id, { incident: data.incident, incident_reference: data.incident ? data.reference : "" });
      await audit("update", data.incident ? `linked to patient safety incident ${data.reference || "(no reference yet)"}` : "incident link removed");
    }
    return { ok: true };
  });

// Averages are worked out by the database. Anonymous answers carry no patient,
// so none can be shown even by mistake.
export const getVisitFeedback = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "complaint.manage" });
    const own = { tenant_id: staff.tenant_id };
    const [asked, named, anonymous, namedRows, anonymousRows] = await Promise.all([
      db.VisitFeedback.count(own),
      db.VisitFeedback.aggregate({ query: { ...own, status: "answered" }, groupBy: "clinic_name", sum: ["rating"] }),
      db.AnonymousFeedback.aggregate({ query: own, groupBy: "clinic_name", sum: ["rating"] }),
      db.VisitFeedback.filter({ ...own, status: "answered", comment: { $ne: "" } }, { sort: "-answered_on", limit: 50 }),
      db.AnonymousFeedback.filter({ ...own, comment: { $ne: "" } }, { sort: "-month", limit: 50 }),
    ]);
    const clinics = {};
    for (const r of [...named.rows, ...anonymous.rows]) {
      const c = (clinics[r.clinic_name] ||= { clinic: r.clinic_name, count: 0, sum: 0 });
      c.count += r.count;
      c.sum += r.sum_rating;
    }
    await writeAudit(db, staff, { action: "read", resourceType: "VisitFeedback", purpose: "service quality", detail: "Opened visit feedback" });
    const list = Object.values(clinics).sort((a, b) => b.count - a.count);
    return {
      asked,
      answered: list.reduce((n, c) => n + c.count, 0),
      clinics: list.map((c) => ({ clinic: c.clinic, count: c.count, average: c.sum / c.count })),
      comments: [
        ...asList(namedRows).map((f) => ({ clinic: f.clinic_name, rating: f.rating, text: f.comment, by: f.answered_by_name, month: f.visit_date.slice(0, 7) })),
        ...asList(anonymousRows).map((f) => ({ clinic: f.clinic_name, rating: f.rating, text: f.comment, by: "", month: f.month })), // No id: it would give away the time.
      ].sort((a, b) => (a.month < b.month ? 1 : -1)),
    };
  });
