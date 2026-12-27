import "server-only";
// The longitudinal record: the consultation summary, diagnoses, allergies,
// the plan (follow-up, referral, documents), templates, timeline and tasks.

import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  loadEncounter,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import {
  allergyState,
  bannerOf,
  careRelationship,
  licenceState,
  permissionsOf,
  threadNotes,
} from "@/server/hospital/consult-rules";
import { searchIcd10, icd10ByCode } from "@/lib/hospital/icd10";
import { resolveTemplates } from "@/lib/hospital/noteTemplates";

export const getConsultation = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ encounterId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.view" });

    let loaded;
    try {
      loaded = await loadEncounter(db, staff, data.encounterId);
    } catch (error) {
      if (error?.code === "RESTRICTED_RECORD") {
        const encounter = await db.Encounter.get(data.encounterId).catch(() => null);
        const patient = encounter
          ? await db.Patient.get(encounter.patient_id).catch(() => null)
          : null;
        return {
          locked: "restricted",
          encounter,
          banner: bannerOf(patient),
          message:
            "This record is restricted. Opening it requires break-glass access: a stated reason, a time limit, and an alert to the privacy officer.",
        };
      }
      throw error;
    }

    const { encounter, patient, access } = loaded;
    const care = await careRelationship(db, staff, patient, encounter);

    if (!care.ok && !access.breakGlass) {
      await writeAudit(db, staff, {
        action: "access_denied",
        resourceType: "Patient",
        resourceId: patient.id,
        patientId: patient.id,
        patientMrn: patient.mrn,
        outcome: "denied",
        detail: "Consultation workspace opened without a care relationship",
      });
      return {
        locked: "no_care_relationship",
        encounter,
        banner: bannerOf(patient),
        message:
          "You are not the clinician caring for this patient. The clinical summary stays hidden until the patient is assigned to you, or you use break-glass access with a stated reason.",
      };
    }

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "Encounter",
      resourceId: encounter.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical care",
      breakGlass: !!access.breakGlass,
      detail: access.breakGlass
        ? `Break-glass: ${access.grant?.reason || "no reason recorded"}`
        : `Care relationship: ${care.basis}`,
    });

    const tenant = staff.tenant_id;
    const scope = { tenant_id: tenant, patient_id: patient.id };

    const [
      allergies,
      problems,
      medications,
      results,
      notes,
      amendments,
      diagnoses,
      savedTemplates,
      followUps,
      referrals,
      documents,
      priorEncounters,
      phrases,
      labOrders,
      drugOrders,
      imagingOrders,
    ] = await Promise.all([
      allergyState(db, tenant, patient.id),
      db.Diagnosis.filter(
        { ...scope, is_problem: true, status: { $in: ["active", "chronic"] } },
        { sort: "-recorded_at", limit: 20 },
      ),
      db.DrugOrder.filter(
        { ...scope, status: { $in: ["active", "partially_dispensed", "dispensed", "completed", "prescribed"] } },
        { sort: "-prescribed_at", limit: 20 },
      ),
      db.LabOrder.filter(
        { ...scope, status: { $in: ["released", "validated"] } },
        { sort: "-released_at", limit: 8 },
      ),
      db.ClinicalNote.filter(
        { tenant_id: tenant, encounter_id: encounter.id },
        { sort: "created_date", limit: 80 },
      ),
      db.NoteAmendment.filter(
        { tenant_id: tenant, patient_id: patient.id },
        { sort: "-amended_at", limit: 40 },
      ),
      db.Diagnosis.filter(
        { tenant_id: tenant, encounter_id: encounter.id },
        { sort: "created_date", limit: 40 },
      ),
      db.NoteTemplate.filter({ tenant_id: tenant, is_active: true }, { limit: 30 }),
      db.FollowUp.filter({ tenant_id: tenant, encounter_id: encounter.id }, { limit: 10 }),
      db.Referral.filter({ tenant_id: tenant, encounter_id: encounter.id }, { limit: 10 }),
      db.ClinicalDocument.filter(scope, { sort: "-uploaded_at", limit: 20 }),
      db.Encounter.filter(
        { ...scope, status: "completed" },
        { sort: "-started_at", limit: 5 },
      ),
      db.SmartPhrase.filter({ tenant_id: tenant, owner_id: staff.user_id }, { limit: 50 }),
      db.LabOrder.filter(
        { tenant_id: tenant, encounter_id: encounter.id },
        { sort: "-ordered_at", limit: 40 },
      ),
      db.DrugOrder.filter(
        { tenant_id: tenant, encounter_id: encounter.id },
        { sort: "-prescribed_at", limit: 40 },
      ),
      db.ImagingOrder.filter(
        { tenant_id: tenant, encounter_id: encounter.id },
        { sort: "-requested_at", limit: 20 },
      ),
    ]);

    const perms = permissionsOf(staff);
    const licence = licenceState(staff);
    const noteRows = asList(notes);

    return {
      locked: null,
      encounter,
      patient,
      banner: bannerOf(patient),
      access: { breakGlass: !!access.breakGlass, grant: access.grant || null },
      careBasis: care.basis,
      allergies,
      problems: asList(problems),
      medications: asList(medications),
      results: asList(results),
      notes: noteRows,
      noteThreads: threadNotes(noteRows),
      amendments: asList(amendments),
      diagnoses: asList(diagnoses),
      templates: resolveTemplates(asList(savedTemplates)),
      followUps: asList(followUps),
      referrals: asList(referrals),
      documents: asList(documents),
      priorEncounters: asList(priorEncounters),
      phrases: asList(phrases),
      labOrders: asList(labOrders),
      drugOrders: asList(drugOrders),
      imagingOrders: asList(imagingOrders),
      licence,
      capabilities: {
        draft: perms.has("note.draft"),
        sign: perms.has("note.sign") && licence.ok,
        amend: perms.has("note.amend") && licence.ok,
        diagnose: perms.has("diagnosis.record"),
        order: perms.has("lab.order"),
        orderImaging: perms.has("imaging.request"),
        prescribe: perms.has("rx.prescribe"),
        template: perms.has("settings.update"),
      },
      me: { id: staff.user_id, name: staff.full_name, role: staff.staff_role },
    };
  });

// ---------------------------------------------------------------------------
// Diagnoses
// ---------------------------------------------------------------------------

export const searchDiagnosis = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ query: z.string().max(80).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    await authorize(db, context.user, { action: "emr.view" });
    return searchIcd10(data.query || "", 12);
  });

export const addDiagnosis = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      code: z.string().max(12).optional(),
      display: z.string().max(200).optional(),
      type: z.enum(["provisional", "differential", "final"]).optional(),
      status: z.enum(["active", "chronic", "resolved"]).optional(),
      onsetDate: z.string().max(20).optional(),
      isProblem: z.boolean().optional(),
      category: z.enum(["primary", "secondary"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "diagnosis.record" });
    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);

    if (encounter.signed_at) {
      throw new AccessError("This visit is signed and can no longer be edited.", "SIGNED_IMMUTABLE");
    }

    const coded = data.code ? icd10ByCode(data.code) : null;
    const freeText = (data.display || "").trim();
    if (!coded && freeText.length < 3) {
      throw new AccessError(
        "Pick an ICD-10 code, or type the diagnosis in full so it can be coded later.",
        "BAD_DIAGNOSIS",
        400,
      );
    }

    const diagnosis = await db.Diagnosis.create({
      tenant_id: staff.tenant_id,
      branch_id: encounter.branch_id || "",
      patient_id: patient.id,
      encounter_id: encounter.id,
      code_system: "ICD-10",
      code: coded ? coded.code : "",
      display: coded ? coded.display : freeText,
      coded: !!coded,
      type: data.type || "provisional",
      status: data.status || "active",
      category: data.category || "primary",
      onset_date: data.onsetDate || "",
      is_problem: data.isProblem ?? data.type === "final",
      recorded_by_id: staff.user_id,
      recorded_by_name: staff.full_name,
      recorded_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Diagnosis",
      resourceId: diagnosis.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical documentation",
      detail: coded
        ? `${coded.code} ${coded.display} (${data.type || "provisional"})`
        : `Uncoded diagnosis recorded: ${freeText}`,
    });

    return diagnosis;
  });

export const setDiagnosisState = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      diagnosisId: z.string().min(1),
      type: z.enum(["provisional", "differential", "final"]).optional(),
      status: z.enum(["active", "chronic", "resolved", "entered_in_error"]).optional(),
      isProblem: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "diagnosis.record" });
    const diagnosis = await db.Diagnosis.get(data.diagnosisId).catch(() => null);
    if (!diagnosis) throw new AccessError("That diagnosis does not exist.", "NOT_FOUND", 404);
    if (diagnosis.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "Diagnosis", diagnosis.id);
    }

    const patch = {};
    if (data.type) patch.type = data.type;
    if (data.status) patch.status = data.status;
    if (typeof data.isProblem === "boolean") patch.is_problem = data.isProblem;
    if (!Object.keys(patch).length) return diagnosis;

    const updated = await db.Diagnosis.update(diagnosis.id, patch);
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Diagnosis",
      resourceId: diagnosis.id,
      patientId: diagnosis.patient_id,
      purpose: "clinical documentation",
      detail: `Diagnosis updated: ${Object.entries(patch)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ")}`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Allergies
// ---------------------------------------------------------------------------

export const recordAllergy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      substance: z.string().min(2).max(120),
      substanceCode: z.string().max(40).optional(),
      reaction: z.string().max(200).optional(),
      severity: z.enum(["mild", "moderate", "severe", "life_threatening"]).optional(),
      verification: z.enum(["confirmed", "unconfirmed"]).optional(),
      note: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const allergy = await db.Allergy.create({
      tenant_id: staff.tenant_id,
      patient_id: patient.id,
      substance: data.substance,
      substance_code: data.substanceCode || "",
      reaction: data.reaction || "",
      severity: data.severity || "mild",
      verification: data.verification || "unconfirmed",
      nka: false,
      note: data.note || "",
      recorded_by_id: staff.user_id,
      recorded_by_name: staff.full_name,
      recorded_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "AllergyIntolerance",
      resourceId: allergy.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical documentation",
      detail: `Allergy recorded: ${data.substance} (${data.severity || "mild"})`,
    });

    return allergy;
  });

export const confirmNoAllergies = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const existing = asList(
      await db.Allergy.filter(
        { tenant_id: staff.tenant_id, patient_id: patient.id, nka: true },
        { limit: 1 },
      ),
    );
    if (existing.length) return existing[0];

    const allergy = await db.Allergy.create({
      tenant_id: staff.tenant_id,
      patient_id: patient.id,
      substance: "No known allergies",
      reaction: "",
      severity: "mild",
      verification: "confirmed",
      nka: true,
      recorded_by_id: staff.user_id,
      recorded_by_name: staff.full_name,
      recorded_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "AllergyIntolerance",
      resourceId: allergy.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical documentation",
      detail: "No known allergies confirmed",
    });

    return allergy;
  });

export const updateAllergy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      allergyId: z.string().min(1),
      reaction: z.string().max(200).optional(),
      severity: z.enum(["mild", "moderate", "severe", "life_threatening"]).optional(),
      verification: z.enum(["confirmed", "unconfirmed", "refuted"]).optional(),
      note: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const allergy = await db.Allergy.get(data.allergyId).catch(() => null);
    if (!allergy) throw new AccessError("That allergy record does not exist.", "NOT_FOUND", 404);
    if (allergy.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "AllergyIntolerance", allergy.id);
    }

    const patch = {};
    if (data.reaction !== undefined) patch.reaction = data.reaction;
    if (data.severity) patch.severity = data.severity;
    if (data.verification) patch.verification = data.verification;
    if (data.note !== undefined) patch.note = data.note;
    if (!Object.keys(patch).length) return allergy;

    const updated = await db.Allergy.update(allergy.id, patch);
    await writeAudit(db, staff, {
      action: "verify",
      resourceType: "AllergyIntolerance",
      resourceId: allergy.id,
      patientId: allergy.patient_id,
      purpose: "clinical documentation",
      detail: `Allergy updated: ${Object.entries(patch)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ")}`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Plan: follow-up, referral, documents
// ---------------------------------------------------------------------------

export const saveFollowUp = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      dueDate: z.string().min(10).max(20),
      reason: z.string().min(3).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);

    const followUp = await db.FollowUp.create({
      tenant_id: staff.tenant_id,
      branch_id: encounter.branch_id || "",
      patient_id: patient.id,
      encounter_id: encounter.id,
      due_date: data.dueDate,
      reason: data.reason,
      clinician_id: encounter.clinician_id || staff.user_id,
      clinician_name: encounter.clinician_name || staff.full_name,
      status: "pending",
      created_by_name: staff.full_name,
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "FollowUp",
      resourceId: followUp.id,
      patientId: patient.id,
      purpose: "clinical care",
      detail: `Follow-up due ${data.dueDate}: ${data.reason}`,
    });

    return followUp;
  });

export const saveReferral = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      toFacility: z.string().min(2).max(160),
      toClinician: z.string().max(160).optional(),
      reason: z.string().min(5).max(600),
      urgency: z.enum(["routine", "urgent", "emergency"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);

    const referral = await db.Referral.create({
      tenant_id: staff.tenant_id,
      patient_id: patient.id,
      encounter_id: encounter.id,
      to_facility: data.toFacility,
      to_clinician: data.toClinician || "",
      reason: data.reason,
      urgency: data.urgency || "routine",
      status: "drafted",
      referring_clinician_id: staff.user_id,
      referring_clinician_name: staff.full_name,
      created_at_iso: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Referral",
      resourceId: referral.id,
      patientId: patient.id,
      purpose: "clinical care",
      detail: `Referral drafted to ${data.toFacility} (${data.urgency || "routine"})`,
    });

    return referral;
  });

export const registerDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      title: z.string().min(2).max(160),
      docType: z
        .enum(["referral_letter", "result_scan", "consent", "identity", "correspondence", "other"])
        .optional(),
      fileUri: z.string().min(3).max(400),
      fileName: z.string().max(200).optional(),
      mime: z.string().max(120).optional(),
      sizeBytes: z.number().min(0).max(20 * 1024 * 1024).optional(),
      note: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.write" });
    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);

    const document = await db.ClinicalDocument.create({
      tenant_id: staff.tenant_id,
      patient_id: patient.id,
      encounter_id: encounter.id,
      title: data.title,
      doc_type: data.docType || "other",
      file_uri: data.fileUri,
      file_name: data.fileName || "",
      mime: data.mime || "",
      size_bytes: data.sizeBytes || 0,
      note: data.note || "",
      uploaded_by_id: staff.user_id,
      uploaded_by_name: staff.full_name,
      uploaded_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "DocumentReference",
      resourceId: document.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical documentation",
      detail: `Document attached: ${data.title}`,
    });

    return document;
  });

// ---------------------------------------------------------------------------
// Templates, phrases, timeline, tasks
// ---------------------------------------------------------------------------

export const saveTemplate = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      templateId: z.string().optional(),
      code: z
        .string()
        .min(2)
        .max(60)
        .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores"),
      name: z.string().min(2).max(120),
      specialty: z.string().max(80).optional(),
      sections: z
        .array(
          z.object({
            key: z
              .string()
              .min(1)
              .max(40)
              .regex(/^[a-z0-9_]+$/, "Field key must be lowercase letters, numbers or underscores"),
            label: z.string().min(1).max(120),
            kind: z.enum(["text", "textarea", "select"]),
            rows: z.number().min(1).max(12).optional(),
            options: z.array(z.string().max(120)).max(20).optional(),
          }),
        )
        .min(1)
        .max(40),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "settings.update" });

    const existing = data.templateId
      ? await db.NoteTemplate.get(data.templateId).catch(() => null)
      : asList(
          await db.NoteTemplate.filter(
            { tenant_id: staff.tenant_id, code: data.code },
            { limit: 1 },
          ),
        )[0] || null;

    if (existing && existing.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "NoteTemplate", existing.id);
    }

    const payload = {
      code: data.code,
      name: data.name,
      specialty: data.specialty || "",
      sections: data.sections,
      version: (existing?.version || 1) + 1,
      is_active: true,
      updated_by_name: staff.full_name,
    };

    const saved = existing
      ? await db.NoteTemplate.update(existing.id, payload)
      : await db.NoteTemplate.create({ tenant_id: staff.tenant_id, ...payload });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "NoteTemplate",
      resourceId: saved.id,
      purpose: "configuration",
      detail: `Template ${data.code} saved at version ${payload.version}`,
    });

    return saved;
  });

export const saveSmartPhrase = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      phraseId: z.string().optional(),
      trigger: z.string().min(2).max(40),
      text: z.string().min(1).max(2000),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.draft" });

    if (data.phraseId) {
      const phrase = await db.SmartPhrase.get(data.phraseId).catch(() => null);
      if (!phrase) throw new AccessError("That phrase does not exist.", "NOT_FOUND", 404);
      if (phrase.owner_id !== staff.user_id) {
        throw new AccessError("That phrase belongs to another user.", "NOT_OWNER");
      }
      return db.SmartPhrase.update(phrase.id, {
        trigger: data.trigger,
        text: data.text,
      });
    }

    return db.SmartPhrase.create({
      tenant_id: staff.tenant_id,
      owner_id: staff.user_id,
      trigger: data.trigger,
      text: data.text,
    });
  });

export const deleteSmartPhrase = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ phraseId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.draft" });
    const phrase = await db.SmartPhrase.get(data.phraseId).catch(() => null);
    if (!phrase) return { ok: true };
    if (phrase.owner_id !== staff.user_id) {
      throw new AccessError("That phrase belongs to another user.", "NOT_OWNER");
    }
    await db.SmartPhrase.delete(phrase.id);
    return { ok: true };
  });

export const getTimeline = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "emr.view" });

    let loaded;
    try {
      loaded = await loadPatient(db, staff, data.patientId);
    } catch (error) {
      if (error?.code === "RESTRICTED_RECORD") {
        return { locked: "restricted", items: [], banner: null };
      }
      throw error;
    }

    const { patient } = loaded;
    const care = await careRelationship(db, staff, patient, null);
    if (!care.ok) {
      return { locked: "no_care_relationship", items: [], banner: bannerOf(patient) };
    }

    const scope = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const [encounters, notes, labs, documents, diagnoses, communications, amendments] = await Promise.all([
      db.Encounter.filter(scope, { sort: "-started_at", limit: 40 }),
      db.ClinicalNote.filter(
        { ...scope, status: { $in: ["signed", "amended"] } },
        { sort: "-signed_at", limit: 60 },
      ),
      db.LabOrder.filter(
        { ...scope, status: { $in: ["resulted", "validated", "released"] } },
        { sort: "-resulted_at", limit: 40 },
      ),
      db.ClinicalDocument.filter(scope, { sort: "-uploaded_at", limit: 40 }),
      db.Diagnosis.filter(scope, { sort: "-recorded_at", limit: 60 }),
      db.ClinicalCommunication.filter(scope, { sort: "-sent_at", limit: 40 }),
      db.RecordAmendment.filter(scope, { sort: "-at", limit: 40 }),
    ]);

    const latestNoteByRoot = new Map();
    for (const note of asList(notes)) {
      const root = note.version_of || note.id;
      const current = latestNoteByRoot.get(root);
      if (!current || (note.version || 1) > (current.version || 1)) latestNoteByRoot.set(root, note);
    }

    const items = [
      ...asList(encounters).map((e) => ({
        id: e.id,
        kind: "encounter",
        at: e.started_at || e.created_date,
        title: `${(e.type || "opd").replace(/_/g, " ")} encounter`,
        subtitle: e.clinician_name || "",
        meta: e.status,
        link: { to: "/encounters/$encounterId", params: { encounterId: e.id } },
      })),
      ...[...latestNoteByRoot.values()].map((n) => ({
        id: n.id,
        kind: "note",
        at: n.signed_at || n.created_date,
        title: `${n.template_name || n.note_type || "Clinical"} note${(n.version || 1) > 1 ? ` v${n.version}` : ""}`,
        subtitle: n.author_name || "",
        meta: n.status,
        link: { to: "/encounters/$encounterId", params: { encounterId: n.encounter_id } },
      })),
      ...asList(labs).map((l) => ({
        id: l.id,
        kind: "result",
        at: l.released_at || l.validated_at || l.resulted_at || l.ordered_at,
        title: l.test_name || "Laboratory result",
        subtitle: l.result_value ? `${l.result_value} ${l.result_unit || ""}`.trim() : "",
        meta: l.result_flag || l.status,
      })),
      ...asList(documents).map((d) => ({
        id: d.id,
        kind: "document",
        at: d.uploaded_at || d.created_date,
        title: d.title,
        subtitle: d.uploaded_by_name || "",
        meta: (d.doc_type || "other").replace(/_/g, " "),
      })),
      ...asList(diagnoses)
        .filter((d) => d.type === "final" || d.is_problem)
        .map((d) => ({
          id: d.id,
          kind: "diagnosis",
          at: d.recorded_at || d.created_date,
          title: d.display,
          subtitle: d.code || "uncoded",
          meta: d.type,
        })),
      ...asList(communications).map((c) => ({
        id: c.id,
        kind: "communication",
        at: c.sent_at,
        title: `Message: ${c.subject}`,
        subtitle: c.author_name,
        meta: c.team_name,
        body: [c.question && `${c.asked_by} asked: ${c.question}`, `Reply: ${c.body}`].filter(Boolean).join("\n"),
      })),
      ...asList(amendments).map((a) => ({
        id: a.id,
        kind: "amendment",
        at: a.at,
        title: a.kind === "amendment" ? `Amendment: ${a.record_label}` : `Patient's statement: ${a.record_label}`,
        subtitle: a.decided_by_name,
        meta: a.request_reference,
        body: a.kind === "amendment" ? `Original: ${a.original}\nCorrected to: ${a.corrected}\nReason: ${a.reason}` : `${a.statement_by}: ${a.statement}\nWhy it was not changed: ${a.reason}`,
      })),
    ]
      .filter((item) => !!item.at)
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "Patient",
      resourceId: patient.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical care",
      detail: "Longitudinal timeline opened",
    });

    return { locked: null, banner: bannerOf(patient), items: items.slice(0, 120) };
  });

export const getMyTasks = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.draft" });

    const drafts = asList(
      await db.ClinicalNote.filter(
        { tenant_id: staff.tenant_id, author_id: staff.user_id, status: "draft" },
        { sort: "saved_at", limit: 40 },
      ),
    );

    const patientIds = [...new Set(drafts.map((d) => d.patient_id).filter(Boolean))];
    const patients = patientIds.length
      ? asList(
          await db.Patient.filter(
            { tenant_id: staff.tenant_id, id: { $in: patientIds } },
            { limit: 60 },
          ),
        )
      : [];
    const byId = new Map(patients.map((p) => [p.id, p]));

    const now = Date.now();
    return drafts.map((note) => {
      const patient = byId.get(note.patient_id);
      const lastSaved = note.saved_at || note.updated_date || note.created_date;
      const hoursOld = lastSaved ? (now - new Date(lastSaved).getTime()) / 3_600_000 : 0;
      return {
        id: note.id,
        encounter_id: note.encounter_id,
        patient_id: note.patient_id,
        patient_name: patient
          ? [patient.given_name, patient.family_name].filter(Boolean).join(" ")
          : "Patient",
        mrn: patient?.mrn || "",
        template_name: note.template_name || note.note_type,
        last_saved: lastSaved,
        hours_old: Math.round(hoursOld * 10) / 10,
        stale: hoursOld > 24,
      };
    });
  });

export const getTemplates = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "settings.update" });
    const saved = asList(
      await db.NoteTemplate.filter({ tenant_id: staff.tenant_id }, { limit: 30 }),
    );
    return { saved, resolved: resolveTemplates(saved) };
  });