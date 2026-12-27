import "server-only";
// The two operations the DICOM bridge calls. They live in a server-only module
// because they are plain functions (not server functions) and must never be
// pulled into the browser bundle.
//
// The credential is the imaging room's integration key. A study is attached to
// an order only when its accession number matches exactly; anything else waits
// in the reconciliation queue for a human and is never attached by name.
import { flowChanged } from "@/server/hospital/flow";
import { patientName } from "@/lib/hospital/format";

const asArray = (res) => (Array.isArray(res) ? res : res?.items || []);
const isoNow = () => new Date().toISOString();
const lagosDay = (iso) =>
  new Date(iso || Date.now()).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

export async function ingestPacsStudy(db, payload) {
  const {
    integrationKey,
    accessionNumber,
    studyInstanceUid,
    modality,
    studyDescription,
    seriesCount,
    instanceCount,
    pacsMode,
    pacsReference,
    dose,
  } = payload;

  const room = asArray(
    await db.ImagingRoom.filter({ integration_key: integrationKey }, { limit: 1 }),
  )[0];
  if (!room) return { ok: false, status: 401, error: "Unknown integration key." };

  const tenantId = room.tenant_id;
  const order = accessionNumber
    ? asArray(
        await db.ImagingOrder.filter(
          { tenant_id: tenantId, accession_number: accessionNumber },
          { limit: 1 },
        ),
      )[0]
    : null;

  const existing = studyInstanceUid
    ? asArray(
        await db.ImagingStudy.filter(
          { tenant_id: tenantId, study_instance_uid: studyInstanceUid },
          { limit: 1 },
        ),
      )[0]
    : null;

  const matched = !!order;

  const studyPayload = {
    tenant_id: tenantId,
    branch_id: order?.branch_id || "",
    patient_id: order?.patient_id || "",
    order_id: order?.id || "",
    accession_number: accessionNumber || "",
    study_instance_uid: studyInstanceUid || "",
    modality: modality || order?.modality || room.modality,
    study_description: studyDescription || order?.procedure_name || "",
    series_count: Number(seriesCount) || 0,
    instance_count: Number(instanceCount) || 0,
    pacs_mode: pacsMode || room.pacs_mode || "orthanc",
    pacs_reference: pacsReference || "",
    received_at: isoNow(),
    matched,
    reconciliation_status: matched ? "matched" : "unmatched",
  };

  const study = existing
    ? await db.ImagingStudy.update(existing.id, studyPayload)
    : await db.ImagingStudy.create(studyPayload);

  if (matched) {
    await db.ImagingOrder.update(order.id, {
      study_uid: studyInstanceUid || order.study_uid || "",
      image_count: Number(instanceCount) || order.image_count || 0,
      status: ["scheduled", "arrived", "in_progress"].includes(order.status)
        ? "acquired"
        : order.status,
    });
    await flowChanged(db, tenantId, order.patient_id);
  }

  if (dose && (dose.dlp || dose.ctdivol || dose.dap || dose.fluoroSeconds)) {
    await db.DoseRecord.create({
      tenant_id: tenantId,
      order_id: order?.id || "",
      study_id: study.id,
      patient_id: order?.patient_id || "",
      modality: studyPayload.modality,
      protocol: studyDescription || order?.procedure_name || "",
      dlp_mgycm: Number(dose.dlp) || 0,
      ctdivol_mgy: Number(dose.ctdivol) || 0,
      dap_gycm2: Number(dose.dap) || 0,
      fluoro_seconds: Number(dose.fluoroSeconds) || 0,
      effective_dose_msv: Number(dose.effectiveDose) || 0,
      recorded_at: isoNow(),
      source: "modality",
    });
    await db.ImagingStudy.update(study.id, { dose_captured: true });
  }

  await db.AuditEvent.create({
    tenant_id: tenantId,
    actor_name: `Modality ${room.ae_title || room.name}`,
    actor_role: "modality",
    action: "create",
    resource_type: "ImagingStudy",
    resource_id: study.id,
    patient_id: order?.patient_id || "",
    detail: matched
      ? `Study ${studyInstanceUid || "(no UID)"} received for accession ${accessionNumber}`
      : `Unmatched study ${studyInstanceUid || "(no UID)"} with accession ${
          accessionNumber || "(none)"
        } sent to reconciliation`,
  });

  return { ok: true, status: 200, matched, study_id: study.id, order_id: order?.id || "" };
}

export async function modalityWorklist(db, integrationKey, dateKey) {
  const room = asArray(
    await db.ImagingRoom.filter({ integration_key: integrationKey }, { limit: 1 }),
  )[0];
  if (!room) return { ok: false, status: 401, error: "Unknown integration key." };

  const orders = asArray(
    await db.ImagingOrder.filter(
      { tenant_id: room.tenant_id, room_id: room.id, status: { $in: ["scheduled", "arrived"] } },
      { sort: "scheduled_at", limit: 100 },
    ),
  ).filter((o) => !dateKey || lagosDay(o.scheduled_at) === dateKey);

  const patients = orders.length
    ? asArray(
        await db.Patient.filter(
          {
            tenant_id: room.tenant_id,
            id: { $in: [...new Set(orders.map((o) => o.patient_id))] },
          },
          { limit: 100 },
        ),
      )
    : [];
  const byId = new Map(patients.map((p) => [p.id, p]));

  await db.AuditEvent.create({
    tenant_id: room.tenant_id,
    actor_name: `Modality ${room.ae_title || room.name}`,
    actor_role: "modality",
    action: "read",
    resource_type: "ImagingWorklist",
    resource_id: room.id,
    detail: `Modality worklist fetched (${orders.length} item(s))`,
  });

  return {
    ok: true,
    status: 200,
    room: { name: room.name, ae_title: room.ae_title, modality: room.modality },
    items: orders.map((o) => {
      const patient = byId.get(o.patient_id);
      return {
        accession_number: o.accession_number,
        order_number: o.order_number,
        modality: o.modality,
        procedure: o.procedure_name,
        body_part: o.body_part,
        laterality: o.laterality,
        contrast: !!o.contrast,
        urgency: o.urgency,
        scheduled_at: o.scheduled_at,
        patient: {
          name: patientName(patient),
          mrn: patient?.mrn || "",
          birth_date: patient?.birth_date || "",
          sex: patient?.sex || "",
        },
        requested_by: o.requested_by_name,
        clinical_indication: o.clinical_indication,
      };
    }),
  };
}