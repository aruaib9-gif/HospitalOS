import "server-only";
// Note lifecycle: draft -> signed -> amended (new version, prior retained),
// plus draft -> discarded. Every path is server-checked and audited.

import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { assertLicensed } from "@/server/hospital/workforce";
import {
  AccessError,
  asList,
  authorize,
  loadEncounter,
  writeAudit,
} from "@/server/hospital/access";
import {
  MEDICAL_DIRECTOR,
  allergyState,
  hasNoteContent,
  licenceState,
  loadNote,
  versionsOf,
} from "@/server/hospital/consult-rules";
import { resolveTemplates } from "@/lib/hospital/noteTemplates";

const sectionValue = z.union([z.string().max(8000), z.number(), z.boolean()]);

export const saveDraft = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      noteId: z.string().optional(),
      noteType: z.enum(["consultation", "nursing"]).optional(),
      templateCode: z.string().max(60).optional(),
      sections: z.record(z.string(), sectionValue).optional(),
      freeText: z.string().max(20000).optional(),
      subjective: z.string().max(8000).optional(),
      objective: z.string().max(8000).optional(),
      assessment: z.string().max(8000).optional(),
      plan: z.string().max(8000).optional(),
      clientRef: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.draft" });
    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);

    if (encounter.signed_at) {
      throw new AccessError(
        "This visit is signed. Use an amendment to change clinical content.",
        "SIGNED_IMMUTABLE",
      );
    }
    if (["completed", "cancelled"].includes(encounter.status)) {
      throw new AccessError(
        "This visit is closed. Reopen it or start a new encounter to keep documenting.",
        "ENCOUNTER_CLOSED",
      );
    }

    const noteType = data.noteType || "consultation";
    let existing = null;
    if (data.noteId) {
      existing = await loadNote(db, staff, data.noteId);
      if (existing.author_id !== staff.user_id) {
        throw new AccessError("Only the author can edit this draft.", "NOT_AUTHOR");
      }
      if (existing.status !== "draft") {
        throw new AccessError(
          "This note is already signed. Use an amendment instead.",
          "SIGNED_IMMUTABLE",
        );
      }
    } else {
      const drafts = asList(
        await db.ClinicalNote.filter(
          {
            tenant_id: staff.tenant_id,
            encounter_id: encounter.id,
            author_id: staff.user_id,
            note_type: noteType,
            status: "draft",
          },
          { limit: 1 },
        ),
      );
      existing = drafts[0] || null;
    }

    const now = new Date().toISOString();
    const payload = {
      sections: data.sections || {},
      free_text: data.freeText || "",
      subjective: data.subjective || "",
      objective: data.objective || "",
      assessment: data.assessment || "",
      plan: data.plan || "",
      saved_at: now,
      client_ref: data.clientRef || "",
    };

    if (existing) return db.ClinicalNote.update(existing.id, payload);

    const savedTemplates = asList(
      await db.NoteTemplate.filter({ tenant_id: staff.tenant_id }, { limit: 30 }),
    );
    const templates = resolveTemplates(savedTemplates);
    const template = templates.find((t) => t.code === data.templateCode) || templates[0] || null;

    const note = await db.ClinicalNote.create({
      tenant_id: staff.tenant_id,
      branch_id: encounter.branch_id || "",
      patient_id: patient.id,
      encounter_id: encounter.id,
      note_type: noteType,
      template_code: template?.code || "",
      template_name: template?.name || "",
      template_version: template?.version || 1,
      template_snapshot: { sections: template?.sections || [] },
      status: "draft",
      version: 1,
      author_id: staff.user_id,
      author_name: staff.full_name,
      author_role: staff.staff_role,
      ...payload,
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "ClinicalNote",
      resourceId: note.id,
      patientId: patient.id,
      patientMrn: patient.mrn,
      purpose: "clinical documentation",
      detail: `${noteType} note draft started`,
    });

    return note;
  });

export const signNote = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ noteId: z.string().min(1), allergiesAck: z.string().max(160).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.sign" });
    await assertLicensed(db, staff, "signing a clinical note");
    const note = await loadNote(db, staff, data.noteId);

    if (note.author_id !== staff.user_id) {
      throw new AccessError("Only the author can sign this note.", "NOT_AUTHOR");
    }
    if (note.status !== "draft") {
      throw new AccessError("This note is already signed.", "ALREADY_SIGNED");
    }

    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");
    if (!hasNoteContent(note)) {
      throw new AccessError("An empty note cannot be signed.", "EMPTY_NOTE");
    }

    // A visit that carries a prescription must not be signed while the allergy
    // status is unknown: that is how a preventable reaction gets through.
    const prescriptions = asList(
      await db.DrugOrder.filter(
        { tenant_id: staff.tenant_id, encounter_id: note.encounter_id },
        { limit: 20 },
      ),
    );
    const allergies = await allergyState(db, staff.tenant_id, note.patient_id);
    if (prescriptions.length && !allergies.recorded) {
      throw new AccessError(
        "This visit carries a prescription but allergy status is not recorded. Record the patient's allergies or confirm “no known allergies” before signing.",
        "ALLERGY_REQUIRED",
      );
    }

    const now = new Date().toISOString();
    const signed = await db.ClinicalNote.update(note.id, {
      status: "signed",
      signed_at: now,
      signed_by_id: staff.user_id,
      signed_by_name: staff.full_name,
      allergies_ack:
        data.allergiesAck ||
        (allergies.nka
          ? "NKA confirmed"
          : allergies.recorded
            ? "Allergies documented"
            : ""),
      saved_at: now,
    });

    await writeAudit(db, staff, {
      action: "sign",
      resourceType: "ClinicalNote",
      resourceId: note.id,
      patientId: note.patient_id,
      purpose: "clinical documentation",
      detail: `${note.note_type} note signed (version ${note.version || 1})`,
    });

    return signed;
  });

export const amendNote = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      noteId: z.string().min(1),
      reason: z.string().min(10).max(400),
      sections: z.record(z.string(), sectionValue).optional(),
      freeText: z.string().max(20000).optional(),
      subjective: z.string().max(8000).optional(),
      objective: z.string().max(8000).optional(),
      assessment: z.string().max(8000).optional(),
      plan: z.string().max(8000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.amend" });
    const note = await loadNote(db, staff, data.noteId);

    if (!["signed", "amended"].includes(note.status)) {
      throw new AccessError("Only a signed note can be amended.", "NOT_SIGNED");
    }
    if (note.author_id !== staff.user_id && staff.staff_role !== MEDICAL_DIRECTOR) {
      throw new AccessError(
        "Only the original author or the medical director can amend this note.",
        "NOT_AUTHOR",
      );
    }

    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");

    const thread = await versionsOf(db, staff, note);
    const root = note.version_of || note.id;
    const latest = thread.reduce(
      (max, v) => ((v.version || 1) > (max?.version || 0) ? v : max),
      null,
    );
    if (latest && latest.id !== note.id) {
      throw new AccessError(
        `Version ${latest.version} is newer than the note you are amending. Open the latest version.`,
        "STALE_VERSION",
      );
    }

    const nextVersion = (note.version || 1) + 1;
    const now = new Date().toISOString();

    const amendment = await db.ClinicalNote.create({
      tenant_id: staff.tenant_id,
      branch_id: note.branch_id || "",
      patient_id: note.patient_id,
      encounter_id: note.encounter_id,
      note_type: note.note_type,
      template_code: note.template_code || "",
      template_name: note.template_name || "",
      template_version: note.template_version || 1,
      template_snapshot: note.template_snapshot || { sections: [] },
      sections: data.sections ?? note.sections ?? {},
      free_text: data.freeText ?? note.free_text ?? "",
      subjective: data.subjective ?? note.subjective ?? "",
      objective: data.objective ?? note.objective ?? "",
      assessment: data.assessment ?? note.assessment ?? "",
      plan: data.plan ?? note.plan ?? "",
      status: "signed",
      version: nextVersion,
      version_of: root,
      amended_from_version: note.version || 1,
      amendment_reason: data.reason,
      author_id: note.author_id,
      author_name: note.author_name,
      author_role: note.author_role || "",
      signed_at: now,
      signed_by_id: staff.user_id,
      signed_by_name: staff.full_name,
      saved_at: now,
    });

    await db.ClinicalNote.update(note.id, { status: "amended" });

    await db.NoteAmendment.create({
      tenant_id: staff.tenant_id,
      patient_id: note.patient_id,
      note_id: root,
      amended_version_id: amendment.id,
      original_version: note.version || 1,
      new_version: nextVersion,
      reason: data.reason,
      author_id: staff.user_id,
      author_name: staff.full_name,
      author_role: staff.staff_role,
      amended_at: now,
    });

    await writeAudit(db, staff, {
      action: "amend",
      resourceType: "ClinicalNote",
      resourceId: amendment.id,
      patientId: note.patient_id,
      purpose: "clinical documentation",
      detail: `Version ${nextVersion} created from version ${note.version || 1}: ${data.reason}`,
    });

    return amendment;
  });

export const discardDraft = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ noteId: z.string().min(1), reason: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "note.draft" });
    const note = await loadNote(db, staff, data.noteId);

    if (note.author_id !== staff.user_id) {
      throw new AccessError("Only the author can discard a draft.", "NOT_AUTHOR");
    }
    if (note.status !== "draft") {
      throw new AccessError("Only a draft can be discarded.", "NOT_DRAFT");
    }

    const discarded = await db.ClinicalNote.update(note.id, {
      status: "discarded",
      discarded_at: new Date().toISOString(),
      discard_reason: data.reason || "",
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "ClinicalNote",
      resourceId: note.id,
      patientId: note.patient_id,
      purpose: "clinical documentation",
      detail: `Draft discarded${data.reason ? `: ${data.reason}` : ""}`,
    });

    return discarded;
  });