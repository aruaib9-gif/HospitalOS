import "server-only";
// The data request register, for records officers and the privacy officer.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import { addDays } from "@/lib/hospital/bookingCore";
import { gatherCopy } from "@/server/portal/copy";
import { longDay } from "@/lib/portal/dates";
import { nameOf, nowIso, today } from "@/server/portal/portal";
import { auditRequest, cancelFee, conflict, decideCorrection, loadRequest, moveRequest } from "@/server/portal/request";
import { DATA_OWNERS, holdersOf, mailStaffSoon, serviceSetting } from "@/server/portal/service";
import { OPEN_REQUEST, REQUEST_KINDS, senderLine } from "@/lib/portal/serviceCore";

const id = z.string().min(1).max(60);
const PAGE = 40;
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};
const FIELDS = { given_name: "Given name", family_name: "Family name", other_names: "Other names", birth_date: "Date of birth", sex: "Sex" };

export const listRequests = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ view: z.enum(["open", "late", "done"]), kind: z.enum(["", ...Object.keys(REQUEST_KINDS)]), mine: z.boolean(), cursor: z.string().max(500).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "datarequest.manage" });
    const base = { tenant_id: staff.tenant_id, ...(actor.branchIds ? { branch_id: { $in: [...actor.branchIds, ""] } } : {}) };
    // A copy that is ready has been answered; only the download is left.
    const working = { status: { $in: ["received", "in_progress", "with_clinician"] } };
    const late = { ...working, due_on: { $lt: today() } };
    const query = { ...base, ...{ open: { status: { $in: OPEN_REQUEST } }, late, done: { status: { $in: ["completed", "refused"] } } }[data.view], ...(data.kind ? { kind: data.kind } : {}), ...(data.mine ? { owner_id: staff.user_id } : {}) };
    const [page, lateCount] = await Promise.all([db.DataRequest.page(query, { sort: data.view === "done" ? "-submitted_at" : "due_on", limit: PAGE, ...(data.cursor ? { cursor: data.cursor } : {}) }), db.DataRequest.count({ ...base, ...late })]);
    const ids = [...new Set(page.items.map((r) => r.patient_id))];
    const patients = Object.fromEntries((ids.length ? asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: ids } }, { limit: 100 })) : []).map((p) => [p.id, p]));
    await writeAudit(db, staff, { action: "read", resourceType: "DataRequest", purpose: "data protection request", detail: "Opened the data request register" });
    return {
      late: lateCount,
      next: page.has_more ? page.next_cursor : "",
      items: page.items.map((r) => ({ id: r.id, reference: r.reference, kind: r.kind, status: r.status, who: senderLine(r.submitted_by_name, r.submitted_by_relation, nameOf(patients[r.patient_id])), owner: r.owner_name, clinician: r.clinician_name || "", due_on: r.due_on, late: r.status !== "ready" && OPEN_REQUEST.includes(r.status) && r.due_on < today() })),
    };
  });

async function open(context, requestId) {
  const db = context.db;
  const { staff, actor } = await authorize(db, context.user, { action: "datarequest.manage" });
  return { db, staff, actor, ...(await loadRequest(db, staff, actor, requestId)) };
}

const peopleWith = async (db, tenantId, roles) => [...new Map((await Promise.all(roles.map((role) => holdersOf(db, tenantId, role)))).flat().map((s) => [s.user_id, { id: s.user_id, name: s.full_name }])).values()];

const feePaid = async (db, row) => !row.fee_kobo || (!!row.invoice_id && (await db.Invoice.get(row.invoice_id)).status === "paid");

export const getRequest = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ requestId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, row, patient } = await open(context, data.requestId);
    const live = OPEN_REQUEST.includes(row.status);
    // What the person who asked would get, as numbers only: this desk handles
    // the request without reading the record.
    const preview =
      row.kind === "copy" && live
        ? await gatherCopy({ db, fresh: true, account: {} }, { id: patient.id, tenant_id: row.tenant_id, birth_date: patient.birth_date || "", relation: row.submitted_by_relation, scope: "full" }, { includeNotes: true, writerId: row.submitted_by_id })
        : null;
    const [owners, clinicians, paid] = await Promise.all([peopleWith(db, staff.tenant_id, DATA_OWNERS), row.kind === "correction" && live ? peopleWith(db, staff.tenant_id, ["doctor"]) : [], feePaid(db, row)]);
    await auditRequest(db, staff, row, patient, "read", "opened");
    const { tenant_id: tenant, submitted_by_id: writer, ...rest } = row;
    return {
      ...rest,
      live,
      late: live && row.status !== "ready" && row.due_on < today(),
      who: senderLine(row.submitted_by_name, row.submitted_by_relation, nameOf(patient)),
      mrn: patient.mrn,
      must_keep: !!row.retain_until && row.retain_until > today(),
      paid,
      owners,
      clinicians,
      fields: row.target === "details" ? Object.entries(FIELDS).map(([key, label]) => ({ key, label, now: patient[key] || "" })) : [],
      preview: preview && { visits: preview.copy.visits.length, notes: preview.copy.visits.reduce((n, v) => n + v.notes.length, 0), results: preview.copy.results.length, medicines: preview.copy.medicines.length, waiting: preview.copy.waiting },
    };
  });

const reason = z.string().trim().min(10, "Give a reason the patient will understand.").max(2000);

export const updateRequest = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.discriminatedUnion("step", [
      z.object({ requestId: id, step: z.literal("start") }),
      z.object({ requestId: id, step: z.literal("owner"), personId: id }),
      z.object({ requestId: id, step: z.literal("clinician"), personId: id }),
      z.object({ requestId: id, step: z.literal("ready"), include_notes: z.boolean() }),
      z.object({ requestId: id, step: z.literal("complete"), reason }),
      z.object({ requestId: id, step: z.literal("refuse"), reason }),
      z.object({ requestId: id, step: z.literal("correct"), field: z.enum(Object.keys(FIELDS)), value: z.string().trim().max(120), reason }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const { db, staff, actor, row, patient } = await open(context, data.requestId);
    const decided = { decided_by_name: staff.full_name, decided_at: nowIso() };
    const move = async (fields) => {
      if (!(await moveRequest(db, staff, row, patient, fields))) throw conflict();
    };

    if (data.step === "start") {
      await move({ status: "in_progress", from: ["received"], text: `${staff.full_name} is working on your request.` });
    } else if (data.step === "owner") {
      const person = (await peopleWith(db, staff.tenant_id, DATA_OWNERS)).find((p) => p.id === data.personId);
      if (!person) refuse("That person cannot handle data requests.");
      await db.DataRequest.update(row.id, { owner_id: person.id, owner_name: person.name });
      await auditRequest(db, staff, row, patient, "update", `given to ${person.name}`);
      if (person.id !== staff.user_id) mailStaffSoon(db, staff.tenant_id, [person.id], { headline: "A data request for you", message: `Request ${row.reference} is now yours. The legal deadline is ${longDay(row.due_on)}.`, path: `/data-requests/${row.id}` });
    } else if (data.step === "clinician") {
      if (row.kind !== "correction" || row.target === "details") refuse("This request does not need a clinician.");
      const person = (await peopleWith(db, staff.tenant_id, ["doctor"])).find((p) => p.id === data.personId);
      if (!person) refuse("Choose a doctor.");
      await move({ status: "with_clinician", from: ["received", "in_progress", "with_clinician"], set: { clinician_id: person.id, clinician_name: person.name }, text: `Sent to ${person.name}, who will decide.` });
      mailStaffSoon(db, staff.tenant_id, [person.id], { headline: "A correction for you to decide", message: "A patient has asked for something in their record to be corrected. Please agree or refuse it, with a reason.", path: "/patient-updates" });
    } else if (data.step === "ready") {
      if (row.kind !== "copy") refuse("Only a copy can be made ready to download.");
      const until = addDays(today(), (await serviceSetting(db, row.tenant_id)).copy_days);
      await move({ status: "ready", from: ["received", "in_progress"], set: { include_notes: data.include_notes, ready_at: nowIso(), open_until: until, ...decided }, text: `Your copy is ready. You can download it here until ${longDay(until)}.` });
    } else if (data.step === "correct") {
      if (row.kind !== "correction" || row.target !== "details") refuse("A clinician decides this correction.");
      if (!actor.permissions.has("patient.demographics.update")) refuse("Only the records team can change patient details. Give this request to a records officer.");
      if (data.field === "birth_date" && !(/^\d{4}-\d{2}-\d{2}$/.test(data.value) && !Number.isNaN(Date.parse(data.value)) && data.value <= today())) refuse("Check the date of birth.");
      if (data.field === "sex" && !["female", "male", "other", "unknown"].includes(data.value)) refuse("Choose a listed value.");
      if (data.field !== "other_names" && !data.value) refuse("Enter the correct value.");
      const before = patient[data.field] || "";
      if (before === data.value) refuse("The record already says that.");
      await decideCorrection(db, staff, row, patient, {
        accept: true,
        record: { type: "details", id: patient.id, label: FIELDS[data.field], original: before || "Blank" },
        corrected: data.value || "Blank",
        reason: data.reason,
        apply: () => db.Patient.update(patient.id, { [data.field]: data.value }),
      });
    } else if (data.step === "refuse") {
      if (row.kind === "correction") {
        if (row.target !== "details") refuse("A clinician decides this correction.");
        await decideCorrection(db, staff, row, patient, { accept: false, record: { type: "details", id: patient.id, label: row.target_label }, reason: data.reason });
      } else {
        await move({ status: "refused", set: { decision_note: data.reason, ...decided }, text: `Not agreed. ${data.reason}` });
        await cancelFee(db, row);
      }
    } else {
      if (["copy", "correction"].includes(row.kind)) refuse("Finish this request another way.");
      if (!(await feePaid(db, row))) refuse("The fee has not been paid yet.");
      await move({ status: "completed", set: { decision_note: data.reason, ...decided }, text: `Done. ${data.reason}` });
    }
    return { ok: true };
  });
