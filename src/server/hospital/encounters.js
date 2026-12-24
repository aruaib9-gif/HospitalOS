import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  CLINICAL_ROLES,
  asList,
  authorize,
  loadEncounter,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import { ensureBillingSeed, postCharges } from "@/server/hospital/charges";

const vitalsSchema = z.object({
  temperature_c: z.number().min(25).max(45).optional(),
  systolic: z.number().min(40).max(300).optional(),
  diastolic: z.number().min(20).max(200).optional(),
  pulse: z.number().min(20).max(250).optional(),
  respiratory_rate: z.number().min(4).max(80).optional(),
  spo2: z.number().min(40).max(100).optional(),
  weight_kg: z.number().min(0.5).max(400).optional(),
  height_cm: z.number().min(20).max(260).optional(),
  pain_score: z.number().min(0).max(10).optional(),
});

function requireClinician(staff) {
  if (!CLINICAL_ROLES.includes(staff.staff_role)) {
    throw new AccessError("Only clinicians can record clinical content.", "ROLE_DENIED");
  }
}

export const createEncounter = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      type: z.enum(["opd", "follow_up", "emergency", "anc"]).optional(),
      triage: z.enum(["emergency", "urgent", "routine"]).optional(),
      chief_complaint: z.string().max(400).optional(),
      department: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "opd", write: true });
    requireClinician(staff);

    const { patient } = await loadPatient(db, staff, data.patientId);

    const encounter = await db.Encounter.create({
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
      patient_id: patient.id,
      encounter_number: `OPD-${Date.now().toString(36).toUpperCase()}`,
      type: data.type || "opd",
      triage: data.triage || "routine",
      department: data.department || staff.department || "General outpatient",
      chief_complaint: data.chief_complaint || "",
      clinician_id: staff.user_id,
      clinician_name: staff.full_name,
      status: "waiting",
      started_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Encounter",
      resourceId: encounter.id,
      patientId: patient.id,
      purpose: "outpatient care",
      detail: `Opened ${encounter.type} encounter`,
    });

    // The consultation charge is raised automatically at the patient's payer
    // price. Billing must never stop a clinician opening a visit.
    try {
      await ensureBillingSeed(db, staff);
      await postCharges(db, staff, {
        patient,
        encounter,
        source: {
          type: "consultation",
          id: encounter.id,
          label: encounter.encounter_number,
        },
        lines: [
          {
            name: `Consultation — ${encounter.department || "General outpatient"}`,
            category: "consultation",
            quantity: 1,
            baseKobo: 0,
          },
        ],
        note: "Consultation",
      });
    } catch {
      // A pricing problem is a finance issue, never a reason to block care.
    }

    return encounter;
  });

export const getEncounter = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ encounterId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "opd" });

    const { encounter, patient, access } = await loadEncounter(db, staff, data.encounterId);

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "Encounter",
      resourceId: encounter.id,
      patientId: patient.id,
      purpose: "clinical care",
      breakGlass: access.breakGlass,
      detail: access.breakGlass ? `Break-glass: ${access.grant.reason}` : "",
    });

    const scope = { tenant_id: staff.tenant_id, encounter_id: encounter.id };
    const [notes, diagnoses, labOrders, drugOrders] = await Promise.all([
      db.ClinicalNote.filter(scope, { sort: "created_date", limit: 40 }),
      db.Diagnosis.filter(scope, { sort: "created_date", limit: 40 }),
      db.LabOrder.filter(scope, { sort: "created_date", limit: 40 }),
      db.DrugOrder.filter(scope, { sort: "created_date", limit: 40 }),
    ]);

    return {
      encounter,
      patient,
      breakGlass: access.breakGlass,
      notes: asList(notes),
      diagnoses: asList(diagnoses),
      labOrders: asList(labOrders),
      drugOrders: asList(drugOrders),
    };
  });

export const saveVitals = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ encounterId: z.string().min(1), vitals: vitalsSchema }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "opd", write: true });
    requireClinician(staff);

    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);
    if (encounter.signed_at) {
      throw new AccessError("This encounter is signed and can no longer be edited.", "SIGNED_IMMUTABLE");
    }

    const now = new Date().toISOString();
    const updated = await db.Encounter.update(encounter.id, {
      vitals: data.vitals,
      vitals_recorded_by: staff.full_name,
      vitals_recorded_at: now,
      status: encounter.status === "waiting" ? "in_consultation" : encounter.status,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Encounter",
      resourceId: encounter.id,
      patientId: patient.id,
      purpose: "vitals",
      detail: "Vitals recorded",
    });

    return updated;
  });

export const setEncounterStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      status: z.enum(["in_consultation", "awaiting_results", "completed"]),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "opd", write: true });
    requireClinician(staff);

    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);
    if (encounter.signed_at) {
      throw new AccessError("This encounter is signed.", "SIGNED_IMMUTABLE");
    }

    const updated = await db.Encounter.update(encounter.id, {
      status: data.status,
      ...(data.status === "completed" ? { ended_at: new Date().toISOString() } : {}),
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Encounter",
      resourceId: encounter.id,
      patientId: patient.id,
      purpose: "clinical care",
      detail: `Encounter status set to ${data.status}`,
    });

    return updated;
  });