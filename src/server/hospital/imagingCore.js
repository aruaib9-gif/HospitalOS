import "server-only";
// Shared server helpers for the imaging module. Kept in one place so ordering,
// reporting and the PACS bridge all apply exactly the same access and safety
// rules.
import {
  asList,
  denyForeign,
  loadPatient,
  notFound,
  writeAudit,
} from "@/server/hospital/access";
import {
  IMAGING_PROCEDURES_SEED,
  MODALITY_META,
} from "@/lib/hospital/imagingReference";
import { ageFrom, patientName } from "@/lib/hospital/format";

export const SETTING_DEFAULTS = {
  pregnancy_age_min: 12,
  pregnancy_age_max: 55,
  contrast_egfr_threshold: 30,
  contrast_creatinine_max_days: 90,
  critical_escalation_minutes: 30,
  preauth_modalities: ["ct", "mri"],
  radiologist_protocol: false,
  default_tat_hours: 24,
  teleradiology_enabled: false,
};

const ROOM_SEED = [
  { name: "X-ray room 1", modality: "xray" },
  { name: "Ultrasound room 1", modality: "ultrasound" },
  { name: "CT suite", modality: "ct" },
  { name: "MRI suite", modality: "mri" },
];

export const ACCESSION_PREFIX = {
  xray: "XR",
  ultrasound: "US",
  ct: "CT",
  mri: "MR",
  mammography: "MG",
  fluoroscopy: "RF",
};

export const OPEN_QUEUE = ["requested", "awaiting_preauth", "awaiting_approval", "protocolled"];
export const WORKABLE = ["scheduled", "arrived", "in_progress"];
export const REPORTABLE = ["acquired", "preliminary", "final"];
export const FINAL_STATES = ["final", "released", "amended"];

export const nowIso = () => new Date().toISOString();
export const hoursFromNow = (h) =>
  new Date(Date.now() + (Number(h) || 24) * 3600_000).toISOString();
export const dayKey = (iso) =>
  new Date(iso || Date.now()).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

export const randomToken = () =>
  `${crypto.randomUUID().replace(/-/g, "")}${Math.random().toString(36).slice(2, 10)}`;

export const branchScope = (staff) =>
  staff.branchIds ? { branch_id: { $in: staff.branchIds } } : {};

export async function ensureSeed(db, tenantId) {
  const [procedures, rooms, settings] = await Promise.all([
    db.ImagingProcedure.count({ tenant_id: tenantId }),
    db.ImagingRoom.count({ tenant_id: tenantId }),
    db.ImagingSetting.count({ tenant_id: tenantId }),
  ]);

  if (!procedures) {
    await db.ImagingProcedure.bulkCreate(
      IMAGING_PROCEDURES_SEED.map((p) => ({ tenant_id: tenantId, is_active: true, ...p })),
    );
  }
  if (!rooms) {
    await db.ImagingRoom.bulkCreate(
      ROOM_SEED.map((r) => ({
        tenant_id: tenantId,
        branch_id: "",
        ...r,
        ae_title: r.modality.toUpperCase(),
        pacs_mode: "none",
        integration_key: randomToken(),
        is_active: true,
      })),
    );
  }
  if (!settings) {
    await db.ImagingSetting.create({ tenant_id: tenantId, ...SETTING_DEFAULTS });
  }
}

export async function settingOf(db, tenantId) {
  const rows = asList(
    await db.ImagingSetting.filter({ tenant_id: tenantId }, { limit: 1 }),
  );
  if (rows.length) return { ...SETTING_DEFAULTS, ...rows[0] };
  const created = await db.ImagingSetting.create({
    tenant_id: tenantId,
    ...SETTING_DEFAULTS,
  });
  return { ...SETTING_DEFAULTS, ...created };
}

export function bannerOf(patient, minimised) {
  if (!patient) return null;
  const base = {
    id: patient.id,
    mrn: patient.mrn,
    name: patientName(patient),
    sex: patient.sex,
    age: ageFrom(patient.birth_date),
    birth_date: patient.birth_date,
  };
  // A teleradiologist gets the minimum needed to report: name, age, sex, MRN.
  if (minimised) return { id: base.id, mrn: base.mrn, name: base.name, sex: base.sex, age: base.age };
  return {
    ...base,
    payer_type: patient.payer_type || "self_pay",
    hmo_name: patient.hmo_name || "",
  };
}

// An external teleradiologist sees only studies inside an active assignment
// window, and only those assigned to them.
async function teleradiologyCovers(db, staff, order) {
  if (staff.staff_role !== "teleradiologist") return true;
  const rows = asList(
    await db.TeleradiologyAssignment.filter(
      { tenant_id: staff.tenant_id, radiologist_staff_id: staff.id, status: "active" },
      { limit: 20 },
    ),
  );
  const now = Date.now();
  return rows.some((a) => {
    const start = new Date(a.window_start).getTime();
    const end = new Date(a.window_end).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || now < start || now > end) return false;
    const ids = a.order_ids || [];
    const modalities = a.modalities || [];
    return ids.includes(order.id) || modalities.includes(order.modality);
  });
}

export async function loadOrder(db, staff, orderId) {
  const order = await db.ImagingOrder.get(orderId).catch(() => null);
  if (!order) throw notFound("Imaging order");
  if (order.tenant_id !== staff.tenant_id) {
    await denyForeign(db, staff, "ImagingOrder", orderId);
  }
  if (staff.branchIds && order.branch_id && !staff.branchIds.includes(order.branch_id)) {
    await denyForeign(db, staff, "ImagingOrder", orderId);
  }
  if (!(await teleradiologyCovers(db, staff, order))) {
    await writeAudit(db, staff, {
      action: "access_denied",
      outcome: "denied",
      resourceType: "ImagingOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      detail: "Teleradiologist opened a study outside an active assignment",
    });
    throw notFound("Imaging order");
  }
  return order;
}

export async function patientOf(db, staff, patientId) {
  const loaded = await loadPatient(db, staff, patientId);
  return loaded.patient;
}

export function auditOrder(db, staff, order, entry) {
  return writeAudit(db, staff, {
    resourceType: "ImagingOrder",
    resourceId: order.id,
    patientId: order.patient_id,
    ...entry,
  });
}

export async function notify(db, staff, payload) {
  if (!payload.staffId) return null;
  return db.ClinicalNotice.create({
    tenant_id: staff.tenant_id,
    patient_id: payload.patientId || "",
    staff_id: payload.staffId,
    kind: payload.kind,
    title: payload.title,
    body: payload.body,
    resource_type: payload.resourceType || "ImagingOrder",
    resource_id: payload.resourceId || "",
    link_to: payload.linkTo || "",
    severity: payload.severity || "info",
  });
}

export async function patientsFor(db, tenantId, orders) {
  const ids = [...new Set(orders.map((o) => o.patient_id).filter(Boolean))];
  if (!ids.length) return new Map();
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: ids } }, { limit: 200 }),
  );
  return new Map(rows.map((p) => [p.id, p]));
}

export function decorate(order, patients) {
  const patient = patients.get(order.patient_id);
  return {
    ...order,
    patient_name: patientName(patient),
    mrn: patient?.mrn || "",
    sex: patient?.sex || "",
    age: ageFrom(patient?.birth_date),
  };
}

export function pregnancyApplies(procedure, patient) {
  if (!procedure?.requires_pregnancy_check) return false;
  if ((patient?.sex || "").toLowerCase() !== "female") return false;
  const age = ageFrom(patient?.birth_date);
  return age === null || age >= 12;
}

export function pregnancyAppliesForBand(procedure, patient, setting) {
  if (!pregnancyApplies(procedure, patient)) return false;
  const age = ageFrom(patient?.birth_date);
  if (age === null) return true;
  return (
    age >= Number(setting.pregnancy_age_min) && age <= Number(setting.pregnancy_age_max)
  );
}

// What still blocks a study from starting. Pure, so the worklist shows exactly
// the reasons the server enforces.
export function checklistBlocks({ order, setting, values, decision }) {
  const blocks = [];
  if (!values.twoIdentifierCheck) {
    blocks.push("Two identifiers (name and MRN) must be checked with the patient.");
  }
  if (order.modality === "mri" && !values.metalScreen) {
    blocks.push("The MRI metal and implant screen must be completed.");
  }
  if (
    ["possibly_pregnant", "pregnant"].includes(order.pregnancy_status) &&
    decision !== "approved"
  ) {
    blocks.push("Pregnancy status needs a radiologist decision before the study can start.");
  }
  if (order.contrast) {
    if (!values.consent) blocks.push("Contrast consent must be recorded.");
    if (!values.creatinineDate) {
      blocks.push("A recent creatinine or eGFR is required before contrast.");
    } else {
      const days = Math.floor(
        (Date.now() - new Date(values.creatinineDate).getTime()) / 86_400_000,
      );
      if (Number.isNaN(days) || days < 0) {
        blocks.push("The creatinine date is not valid.");
      } else if (days > Number(setting.contrast_creatinine_max_days)) {
        blocks.push(
          `Creatinine is ${days} days old (limit ${setting.contrast_creatinine_max_days}). A radiologist must approve, or repeat the test.`,
        );
      }
    }
    const egfr = Number(values.egfrValue);
    if (
      values.egfrValue != null &&
      !Number.isNaN(egfr) &&
      egfr < Number(setting.contrast_egfr_threshold)
    ) {
      blocks.push(
        `eGFR ${egfr} is below the configured threshold of ${setting.contrast_egfr_threshold}. A radiologist must approve.`,
      );
    }
    if (values.contrastAllergy) {
      if (decision !== "approved") {
        blocks.push("A documented contrast allergy needs a radiologist decision.");
      }
      if (!values.premedicationNote) {
        blocks.push(
          "Record the premedication given before a contrast study in an allergic patient.",
        );
      }
    }
  }
  return blocks;
}

export async function issueAccession(db, tenantId, modality) {
  const prefix = ACCESSION_PREFIX[modality] || "IM";
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  for (let i = 0; i < 6; i += 1) {
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const candidate = `${prefix}${day}-${suffix}`;
    const clash = await db.ImagingOrder.count({
      tenant_id: tenantId,
      accession_number: candidate,
    });
    if (!clash) return candidate;
  }
  return `${prefix}${day}-${Date.now().toString(36).toUpperCase()}`;
}

export const modalityMeta = (key) => MODALITY_META[key] || MODALITY_META.xray;

// Resolves a time-limited viewer token. The viewer route calls this; the token,
// not a session, is the credential, and every use is audited.
export async function resolveViewerToken(db, token) {
  const grant = asList(await db.ViewerGrant.filter({ token }, { limit: 1 }))[0];
  if (!grant) return { ok: false, status: 404, error: "This link is not valid." };
  if (grant.revoked_at) return { ok: false, status: 403, error: "This link has been revoked." };
  if (new Date(grant.expires_at).getTime() < Date.now()) {
    return { ok: false, status: 403, error: "This link has expired." };
  }

  const setting = asList(
    await db.ImagingSetting.filter({ tenant_id: grant.tenant_id }, { limit: 1 }),
  )[0];

  if (!grant.used_at) {
    await db.ViewerGrant.update(grant.id, { used_at: nowIso() });
  }
  await db.AuditEvent.create({
    tenant_id: grant.tenant_id,
    actor_id: grant.staff_id || "",
    actor_name: grant.staff_name || "External recipient",
    actor_role: grant.purpose === "release" ? "external" : "clinical",
    action: "read",
    resource_type: "ImagingStudy",
    resource_id: grant.order_id,
    patient_id: grant.patient_id,
    purpose: grant.purpose === "release" ? "image release" : "image viewing",
    detail: `Viewer opened under a time-limited grant (study ${grant.study_uid || "unknown"})`,
  });

  return {
    ok: true,
    status: 200,
    study_uid: grant.study_uid,
    viewer_url: setting?.viewer_url || "",
    pacs_web_base: setting?.pacs_web_base || "",
    purpose: grant.purpose,
  };
}