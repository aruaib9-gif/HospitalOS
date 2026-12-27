import "server-only";
// Moving a data request along. Every move is seen by the patient, audited, and
// happens once however many people have the request open.
import { AccessError, asList, notFound, writeAudit } from "@/server/hospital/access";
import { changed, nameOf, nowIso } from "@/server/portal/portal";
import { tellWriter, writerOf } from "@/server/portal/service";
import { OPEN_REQUEST, REQUEST_KINDS } from "@/lib/portal/serviceCore";

export async function loadRequest(db, staff, actor, requestId, extra = {}) {
  const row = asList(await db.DataRequest.filter({ tenant_id: staff.tenant_id, id: requestId, ...extra }, { limit: 1 }))[0];
  if (!row || (actor.branchIds && row.branch_id && !actor.branchIds.includes(row.branch_id))) throw notFound("Request");
  return { row, patient: await db.Patient.get(row.patient_id) };
}

export const auditRequest = (db, staff, row, patient, action, detail) =>
  writeAudit(db, staff, { action, resourceType: "DataRequest", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "data protection request", detail: `${row.reference}, ${REQUEST_KINDS[row.kind].label.toLowerCase()}: ${detail}` });

export async function moveRequest(db, staff, row, patient, { status, set = {}, text, from = OPEN_REQUEST }) {
  const mine = await db.DataRequest.updateMany({ id: row.id, status: { $in: from } }, { $set: { ...set, status }, $push: { history: { at: nowIso(), status, text } } });
  if (!changed(mine)) return false;
  await auditRequest(db, staff, row, patient, "update", text);
  await tellWriter(db, writerOf(row), { kind: "data_request", text: `Your request ${row.reference} has an update. Open My data requests to see it.` });
  return true;
}

export const conflict = () => new AccessError("Someone has already dealt with this. Refresh the page.", "REFUSED", 409);

// An unpaid fee is cancelled with the request it was for.
export async function cancelFee(db, row) {
  if (row.invoice_id) await db.Invoice.updateMany({ id: row.invoice_id, status: "open", paid_kobo: 0 }, { $set: { status: "void", balance_kobo: 0, patient_due_kobo: 0 } });
}

/**
 * The end of a correction request. Agreed: an amendment that keeps what the
 * record said. Not agreed: the patient's own words, attached to the record.
 */
export async function decideCorrection(db, staff, row, patient, { accept, record, corrected, reason, apply }) {
  const amendment = await db.RecordAmendment.create({
    tenant_id: row.tenant_id,
    patient_id: patient.id,
    encounter_id: record.encounter_id || (row.target === "visit" ? row.target_id : ""),
    request_id: row.id,
    request_reference: row.reference,
    kind: accept ? "amendment" : "statement",
    record_type: record.type,
    record_id: record.id || "",
    record_label: record.label,
    original: record.original || "",
    corrected: accept ? corrected : "",
    reason,
    statement: row.details,
    statement_by: row.submitted_by_relation === "self" ? row.submitted_by_name : `${row.submitted_by_name} for ${nameOf(patient)}`,
    decided_by_id: staff.user_id,
    decided_by_name: staff.full_name,
    at: nowIso(),
  });
  const moved = await moveRequest(db, staff, row, patient, {
    status: accept ? "completed" : "refused",
    set: { amendment_id: amendment.id, decision_note: reason, decided_by_name: staff.full_name, decided_at: nowIso() },
    text: accept ? `Agreed. The record now shows the correction. ${reason}` : `Not agreed. ${reason} Your statement is now attached to the record.`,
  });
  if (!moved) {
    await db.RecordAmendment.delete(amendment.id);
    throw conflict();
  }
  if (accept && apply) await apply();
  await writeAudit(db, staff, { action: "amend", resourceType: "RecordAmendment", resourceId: amendment.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "data protection request", detail: `${row.reference}: ${accept ? "amendment added to" : "patient's statement attached to"} ${record.label}` });
}
