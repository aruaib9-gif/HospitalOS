import "server-only";
// Data requests from the patient's side: asking, following, and downloading.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { nextInvoiceNumber } from "@/server/hospital/charges";
import { formatMoney } from "@/lib/hospital/format";
import { copyPdf, fhirFile, gatherCopy } from "@/server/portal/copy";
import { longDay } from "@/lib/portal/dates";
import { patientMark } from "@/server/portal/pdf";
import { privacyRules } from "@/lib/portal/portalCore";
import { auditPortal, loadPortal, nowIso, requireFresh, requirePerson, today } from "@/server/portal/portal";
import { facility, privateContext } from "@/server/portal/record";
import { DATA_OWNERS, holdersOf, mailStaffSoon, newReference, ownerFor, serviceSetting, tellWriter, writerOf } from "@/server/portal/service";
import { OPEN_REQUEST, REQUEST_KINDS, TARGETS, canRequest, dataDue, retainUntil } from "@/lib/portal/serviceCore";

const id = z.string().min(1).max(60);
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (!canRequest(person)) {
    await auditPortal(portal, person, { action: "access_denied", outcome: "denied", resourceType: "DataRequest", detail: `Asked for data requests with ${person.scope} access` });
    throw new AccessError("Your access does not cover data requests. The patient can ask, or a parent, guardian or legal authority with full access.", "REFUSED");
  }
  return { portal, db: portal.db, person, own: { tenant_id: person.tenant_id, patient_id: person.id } };
}

const mine = ({ portal, person, own }) => (person.relation === "self" ? own : { ...own, submitted_by_id: portal.user.id });

// Visits and allergies this person may already see, to point at when asking
// for a correction.
async function targetsFor({ portal, db, person, own }) {
  const [context, encounters, allergies] = await Promise.all([
    privateContext(portal, person),
    db.Encounter.filter({ ...own, status: { $ne: "cancelled" } }, { sort: "-created_date", limit: 100 }),
    db.Allergy.filter({ ...own, nka: { $ne: true }, verification: { $ne: "refuted" } }, { sort: "-recorded_at", limit: 50 }),
  ]);
  const day = (e) => e.started_at || e.created_date;
  const rows = asList(encounters).sort((a, b) => (day(a) < day(b) ? 1 : -1));
  const rules = privacyRules(person, { ...context.raw, encounters: rows, orders: [] }, context.view);
  return {
    encounters: rows,
    visits: rows
      .filter((e) => !(rules.parentGate && (rules.listUnknown || rules.visitPrivate(e.id))))
      .map((e) => ({ id: e.id, label: `${longDay((e.started_at || e.created_date).slice(0, 10))}, ${e.department || "Outpatient"}`, clinician_id: e.clinician_id })),
    allergies: asList(allergies).map((a) => ({ id: a.id, label: a.substance })),
  };
}

export const getRequests = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId);
    const { portal, db, person } = opened;
    const [rows, setting, targets] = await Promise.all([db.DataRequest.filter(mine(opened), { sort: "-submitted_at", limit: 50 }), serviceSetting(db, person.tenant_id), targetsFor(opened)]);
    await auditPortal(portal, person, { action: "read", resourceType: "DataRequest", detail: "Opened data requests" });
    const label = ({ id: rowId, label: text }) => ({ id: rowId, label: text });
    return {
      fresh: portal.fresh,
      days: setting.data_days,
      fee_kobo: setting.report_fee_kobo,
      years: setting.retention_years,
      visits: targets.visits.map(label),
      allergies: targets.allergies.map(label),
      items: asList(rows).map((r) => ({
        id: r.id,
        reference: r.reference,
        kind: r.kind,
        about: r.target_label || r.recipient || "",
        text: r.details || "",
        status: r.status,
        by: r.submitted_by_relation === "self" ? "" : r.submitted_by_name,
        owner: r.owner_name,
        due_on: OPEN_REQUEST.includes(r.status) && r.status !== "ready" ? r.due_on : "",
        fee_kobo: r.fee_kobo || 0,
        download_until: r.kind === "copy" && r.ready_at && r.open_until >= today() ? r.open_until : "",
        history: r.history || [],
      })),
    };
  });

const words = z.string().trim().min(10, "Tell us a little more.").max(3000);

export const sendRequest = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.discriminatedUnion("kind", [
      z.object({ patientId: id, kind: z.literal("copy") }),
      z.object({ patientId: id, kind: z.literal("correction"), target: z.enum(Object.keys(TARGETS)), targetId: z.string().max(60), text: words }),
      z.object({ patientId: id, kind: z.enum(["restriction", "objection", "deletion"]), text: words }),
      z.object({ patientId: id, kind: z.literal("report"), recipient: z.string().trim().min(3, "Say who the report is for.").max(200), text: words, agreed: z.literal(true, "Please tick that you agree."), fee_kobo: z.number().int().min(0) }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person, own } = opened;
    requireFresh(portal);
    const [setting, waiting] = await Promise.all([serviceSetting(db, person.tenant_id), db.DataRequest.filter({ ...own, status: { $in: OPEN_REQUEST } }, { limit: 20 })]);
    if (data.kind === "copy" && asList(waiting).some((r) => r.kind === "copy" && r.submitted_by_id === portal.user.id)) refuse("You have already asked for a copy. You can follow it below.");
    if (asList(waiting).length >= 10) refuse("The hospital is still working on your other requests. Please call if it is urgent.");
    if (data.kind === "report" && data.fee_kobo !== setting.report_fee_kobo) refuse(`The fee is now ${formatMoney(setting.report_fee_kobo)}. Please check it and send again.`);

    const at = nowIso();
    const [patient, targets, owner] = await Promise.all([db.Patient.get(person.id), targetsFor(opened), ownerFor(db, person.tenant_id, setting.data_owner_id, DATA_OWNERS)]);
    const row = {
      ...own,
      branch_id: patient.branch_id || "",
      reference: newReference("D"),
      kind: data.kind,
      details: data.text || "",
      status: "received",
      submitted_by_id: portal.user.id,
      submitted_by_name: portal.account.display_name,
      submitted_by_relation: person.relation,
      submitted_at: at,
      due_on: dataDue(at, setting.data_days),
      owner_id: owner.id,
      owner_name: owner.name,
    };
    row.history = [{ at, status: "received", text: `We have your request. We will answer by ${longDay(row.due_on)}. ${owner.name ? `${owner.name} is looking after it.` : ""}`.trim() }];

    if (data.kind === "correction") {
      const list = { visit: targets.visits, allergy: targets.allergies }[data.target];
      const target = list?.find((t) => t.id === data.targetId);
      if (list && !target) refuse("Choose what you want corrected.");
      Object.assign(row, { target: data.target, target_id: target?.id || "", target_label: target?.label || TARGETS[data.target] });
      // Clinical facts go to the clinician of that visit, or of the last one.
      const clinicianId = data.target === "details" ? "" : target?.clinician_id || targets.encounters[0]?.clinician_id;
      // Only a doctor can amend. For anyone else, the owner picks who decides.
      const clinician = clinicianId && (await holdersOf(db, person.tenant_id, "doctor")).find((s) => s.user_id === clinicianId);
      if (clinician) {
        Object.assign(row, { clinician_id: clinician.user_id, clinician_name: clinician.full_name, status: "with_clinician" });
        row.history.push({ at, status: "with_clinician", text: `Sent to ${clinician.full_name}, who will decide.` });
      }
    }
    if (data.kind === "deletion") {
      const last = targets.encounters[0];
      row.retain_until = retainUntil({ birthDate: patient.birth_date, lastVisit: last ? (last.started_at || last.created_date).slice(0, 10) : "", today: today(), years: setting.retention_years });
      row.history.push({
        at,
        status: "received",
        text:
          row.retain_until > today()
            ? `The hospital must keep medical records for ${setting.retention_years} years after the last visit, and longer for children. Yours must be kept until ${longDay(row.retain_until)}, so they cannot be deleted before then. Your request is still recorded. We will check if any other data about you can be deleted, and write to you here.`
            : "Your records are past the time the hospital must keep them. We will check them and write to you here.",
      });
    }
    if (data.kind === "report") {
      Object.assign(row, { recipient: data.recipient, fee_kobo: setting.report_fee_kobo });
      if (row.fee_kobo > 0) row.history.push({ at, status: "received", text: `The fee is ${formatMoney(row.fee_kobo)}. The bill is under Bills. We finish the report after it is paid.` });
    }

    const saved = await db.DataRequest.create(row);
    if (row.fee_kobo > 0) {
      const name = "Medical report fee";
      const invoice = await db.Invoice.create({
        ...own,
        branch_id: row.branch_id,
        encounter_id: "",
        invoice_number: await nextInvoiceNumber(db, person.tenant_id),
        lines: [{ code: "REPORT", name, category: "other", quantity: 1, unit_price_kobo: row.fee_kobo, line_total_kobo: row.fee_kobo }],
        subtotal_kobo: row.fee_kobo,
        discount_kobo: 0,
        total_kobo: row.fee_kobo,
        paid_kobo: 0,
        balance_kobo: row.fee_kobo,
        patient_due_kobo: row.fee_kobo,
        covered_kobo: 0,
        currency: "NGN",
        payer_type: "self_pay",
        status: "open",
        notes: `Data request ${row.reference}`,
        issued_by_name: "Patient portal",
        issued_at: at,
      });
      await db.DataRequest.update(saved.id, { invoice_id: invoice.id });
    }
    await auditPortal(portal, person, { action: "create", resourceType: "DataRequest", resourceId: saved.id, detail: `${row.reference}: ${REQUEST_KINDS[data.kind].label}${data.kind === "report" ? ` for ${data.recipient}. Agreed to share` : ""}` });
    await tellWriter(db, writerOf(saved), { kind: "data_request", text: `We have your request. Your reference is ${row.reference}.` });
    mailStaffSoon(db, person.tenant_id, [owner.id], { headline: "New data request", message: `Request ${row.reference} is yours to handle. The legal deadline is ${longDay(row.due_on)}.`, path: `/data-requests/${saved.id}` });
    if (row.clinician_id) mailStaffSoon(db, person.tenant_id, [row.clinician_id], { headline: "A correction for you to decide", message: "A patient has asked for something in their record to be corrected. Please agree or refuse it, with a reason.", path: "/patient-updates" });
    return { reference: row.reference };
  });

// Built fresh from the record each time, by the rules for whoever is asking.
export const downloadCopy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, requestId: id, format: z.enum(["pdf", "fhir"]) }))
  .handler(async ({ data, context }) => {
    const opened = await open(context, data.patientId, { live: true });
    const { portal, db, person } = opened;
    requireFresh(portal);
    const row = asList(await db.DataRequest.filter({ ...mine(opened), id: data.requestId, kind: "copy" }, { limit: 1 }))[0];
    if (!row?.ready_at || row.open_until < today()) throw notFound("Copy");
    const { copy, view } = await gatherCopy(portal, person, { includeNotes: row.include_notes, writerId: portal.user.id });
    if (view.hideSensitive) refuse("Your records are hidden for a short time because your sign-in changed. Call the hospital if you need them now.");
    const mark = patientMark(person.name);
    const place = await facility(db, person.tenant_id);
    const at = nowIso();
    const file =
      data.format === "pdf"
        ? { name: `records-${row.reference}.pdf`, pdf: await copyPdf({ facility: place, copy, mark }) }
        : { name: `records-${row.reference}.json`, type: "application/fhir+json", pdf: fhirFile(copy, { facility: place, mark, at }) };
    await db.DataRequest.updateMany({ id: row.id, status: "ready" }, { $set: { status: "completed" }, $push: { history: { at, status: "completed", text: "Downloaded." } } });
    await auditPortal(portal, person, { action: "export", resourceType: "DataRequest", resourceId: row.id, detail: `${row.reference}: downloaded a copy of the record (${data.format === "pdf" ? "PDF" : "FHIR file"})` });
    return file;
  });
