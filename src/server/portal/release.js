import "server-only";
// Decides, for every result the laboratory or radiology releases, whether and
// when the patient sees it. One ResultRelease row per order. The portal shows
// a result only when its row says "released", so a missing row means hidden.
import { asList, writeAudit } from "@/server/hospital/access";
import { cached } from "@/server/hospital/cache";
import { sendToPatient } from "@/server/portal/message";
import { changed, nowIso } from "@/server/portal/portal";
import { RELEASE_DEFAULT, decideRelease, labIsNormal, statusAfterCorrection, statusFor } from "@/lib/portal/releaseCore";

export const systemActor = (tenantId) => ({ tenant_id: tenantId, full_name: "Patient portal", staff_role: "system" });
export const releaseEntity = { lab: "LabOrder", imaging: "ImagingOrder" };

const orNull = (promise) =>
  promise.catch((error) => {
    if (error?.status === 404) return null;
    throw error;
  });

export async function releaseSetting(db, tenantId) {
  const row = await cached(`release-setting:${tenantId}`, 60, async () => asList(await db.ReleaseSetting.filter({ tenant_id: tenantId }, { limit: 1 }))[0] || {});
  return { ...RELEASE_DEFAULT, ...row };
}

async function readLab(db, order, confirmed) {
  const result = order.result_id ? await db.LabResult.get(order.result_id) : null;
  const flag = order.result_flag || "";
  const numeric = result?.value_numeric ?? null;
  return {
    source: "lab",
    code: order.test_code || "",
    name: order.test_name,
    version: order.result_version || 1,
    flag,
    numeric: numeric !== null,
    critical: flag.startsWith("critical"),
    normal: labIsNormal({ flag, value: order.result_value, numeric, low: result?.reference_low, high: result?.reference_high, comment: order.result_comment, confirmed }),
    text: `${order.result_value || ""} ${order.result_comment || ""}`,
    clinician_id: order.ordered_by_id || "",
    clinician_name: order.ordered_by_name || "",
    ordered_at: order.ordered_at || order.created_date,
  };
}

async function readImaging(db, order, confirmed) {
  const [report, addenda] = await Promise.all([db.RadiologyReport.get(order.report_id), db.ReportAddendum.filter({ order_id: order.id }, { limit: 50 })]);
  const added = asList(addenda);
  return {
    source: "imaging",
    code: order.procedure_code || "",
    name: order.procedure_name,
    version: report.version || 1,
    flag: "",
    numeric: false,
    critical: !!report.critical,
    // Nothing in an addendum can be classified, so it always needs a clinician.
    normal: !!confirmed && !report.critical && !added.length,
    text: [report.findings, report.impression, report.recommendation, JSON.stringify(report.structured || {}), ...added.map((a) => a.body)].join(" "),
    clinician_id: order.requested_by_id || "",
    clinician_name: order.requested_by_name || "",
    ordered_at: order.requested_at || order.created_date,
  };
}

export const readResult = (db, source, order, confirmed) => (source === "lab" ? readLab : readImaging)(db, order, confirmed);

const tell = (db, row, kind, text) => sendToPatient(db, row, { category: "service", kind, text, clinical: true });

export const tellReleased = (db, row) =>
  row.was_seen
    ? tell(db, row, "result_corrected", "A result you saw has been corrected. Log in and open Results to view it.")
    : tell(db, row, "new_result", "New result. Log in and open Results to view it.");

const statusFields = (status, setting) => ({
  status,
  visible_at: status === "released" ? nowIso() : status === "scheduled" ? new Date(Date.now() + setting.auto_hours * 3_600_000).toISOString() : "",
  ...(status === "held" ? { held_at: nowIso(), how: "", note: "", summary: "", reminded_at: "", escalated_at: "", escalated_to_ids: [], escalated_to_name: "" } : {}),
});

/** confirmed: the lab or radiologist ticked "the whole result is normal". */
export async function recordRelease(db, source, order, { confirmed = false, corrected = false } = {}) {
  const [setting, next, rows] = await Promise.all([
    releaseSetting(db, order.tenant_id),
    readResult(db, source, order, confirmed),
    db.ResultRelease.filter({ tenant_id: order.tenant_id, order_id: order.id }, { sort: "created_date", limit: 1 }),
  ]);
  const before = asList(rows)[0];
  // A report entered in error may be followed by a fresh one on the same order.
  if (before && !corrected && before.status !== "withdrawn") return before;

  const decision = decideRelease(next, setting);
  const status = before ? statusAfterCorrection(before, decision, next, setting) : statusFor(decision, setting);
  const { numeric, critical, text, ordered_at: orderedAt, ...facts } = next;
  const seen = !!before && (before.was_seen || before.status === "released");
  const fields = {
    ...facts,
    ...decision,
    ...statusFields(status, setting),
    ...(status === "released" && before?.status !== "released" ? { how: "auto", released_at: nowIso() } : {}),
    // A note about the old value must not stand beside the new one.
    ...(seen ? { was_seen: true, corrected_at: nowIso(), note: "", summary: "" } : {}),
  };
  let row;
  if (before) row = await db.ResultRelease.update(before.id, fields);
  else {
    const encounter = order.encounter_id ? await orNull(db.Encounter.get(order.encounter_id)) : null;
    row = await db.ResultRelease.create({
      ...fields,
      tenant_id: order.tenant_id,
      branch_id: order.branch_id || "",
      patient_id: order.patient_id,
      encounter_id: order.encounter_id || "",
      order_id: order.id,
      department: encounter?.department || "",
      visit_date: new Date(orderedAt).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }),
    });
  }
  await writeAudit(db, systemActor(order.tenant_id), {
    action: "update",
    resourceType: "ResultRelease",
    resourceId: row.id,
    patientId: order.patient_id,
    purpose: "patient portal",
    detail: `${next.name} v${next.version}: ${status}${decision.reasons.length ? ` (${decision.reasons.join(", ").toLowerCase()})` : ""}${corrected ? ", after a correction" : ""}`,
  });
  if (status === "released") await tellReleased(db, row);
  else if (seen) await tell(db, row, "result_correcting", "A result you saw is being corrected. Your clinic will explain it to you.");
  return row;
}

// The result itself is already filed when this runs. A failure here must not
// undo or hide that; the daily check picks up anything left without a decision.
export async function resultFiled(db, source, order, options) {
  try {
    await recordRelease(db, source, order, options);
  } catch (error) {
    console.error("patient release not recorded", order.id, error);
    // An old version must not stay on show while its correction is unrecorded.
    if (options?.corrected) await db.ResultRelease.updateMany({ order_id: order.id, status: "released" }, { $set: { status: "held", held_at: nowIso(), was_seen: true, reasons: ["Corrected"], corrected_at: nowIso() } });
  }
}

export async function withdrawRelease(db, order) {
  const row = asList(await db.ResultRelease.filter({ tenant_id: order.tenant_id, order_id: order.id, status: { $ne: "withdrawn" } }, { limit: 1 }))[0];
  if (!row) return;
  await db.ResultRelease.update(row.id, { status: "withdrawn" });
  if (row.status === "released") await tell(db, row, "result_withdrawn", "A result you saw was entered by mistake and has been removed. Your clinic will explain it to you.");
}

// Shows normal results once their delay has passed. Each is checked again, in
// case the result or the hospital's rules changed while it waited.
export async function publishDue(db) {
  let shown = 0;
  for (const row of asList(await db.ResultRelease.filter({ status: "scheduled", visible_at: { $lte: nowIso() } }, { sort: "visible_at", limit: 100 }))) {
    const order = await orNull(db[releaseEntity[row.source]].get(row.order_id));
    if (!order || order.status !== "released" || order.entered_in_error) {
      await db.ResultRelease.update(row.id, { status: "withdrawn" });
      continue;
    }
    const setting = await releaseSetting(db, row.tenant_id);
    const decision = decideRelease(await readResult(db, row.source, order, row.normal), setting);
    const status = decision.category === "auto" ? "released" : statusFor(decision, setting);
    const fields = { ...decision, ...statusFields(status, setting), ...(status === "released" ? { how: "auto", released_at: nowIso() } : {}) };
    if (!changed(await db.ResultRelease.updateMany({ id: row.id, status: "scheduled", version: row.version }, { $set: fields }))) continue;
    if (status !== "released") continue;
    await writeAudit(db, systemActor(row.tenant_id), { action: "result_release", resourceType: "ResultRelease", resourceId: row.id, patientId: row.patient_id, purpose: "patient portal", detail: `${row.name}: normal result shown to the patient automatically` });
    await tellReleased(db, row);
    shown += 1;
  }
  return shown;
}
