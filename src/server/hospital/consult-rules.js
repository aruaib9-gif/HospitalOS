import "server-only";
// Shared rules for the consultation workspace. Kept out of the server-function
// modules so both of them apply exactly the same checks.

import { AccessError, asList, denyForeign } from "@/server/hospital/access";

export const DAY = 86_400_000;
export const MEDICAL_DIRECTOR = "medical_director";

export const lagosDate = (date = new Date()) =>
  date.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

export const permissionsOf = (staff) => staff.__actor?.permissions || new Set();

export const bannerOf = (patient) =>
  patient
    ? {
        id: patient.id,
        mrn: patient.mrn,
        name: [patient.given_name, patient.family_name].filter(Boolean).join(" "),
        sex: patient.sex,
        birth_date: patient.birth_date,
        restricted: !!patient.restricted,
      }
    : null;

// A clinician signs with a licence. No recorded expiry, or an expired one, means
// they can document but the signature is withheld.
export function licenceState(staff) {
  const expiry = staff.licence_expiry || "";
  if (!expiry) {
    return {
      ok: false,
      expiry,
      message:
        "No professional licence expiry is recorded on your staff profile, so you can draft but not sign. Ask your facility administrator to record it.",
    };
  }
  if (expiry < lagosDate()) {
    return {
      ok: false,
      expiry,
      message: `Your professional licence expired on ${expiry}, so you can draft but not sign. Renew it with your facility administrator.`,
    };
  }
  return { ok: true, expiry, message: "" };
}

// Care relationship: the encounter is theirs, or they have cared for this
// patient before. Anything else needs break-glass.
export async function careRelationship(db, staff, patient, encounter) {
  if (encounter && (encounter.clinician_id === staff.user_id || !encounter.clinician_id)) {
    return { ok: true, basis: "clinician of this encounter" };
  }
  const mine = asList(
    await db.Encounter.filter(
      { tenant_id: staff.tenant_id, patient_id: patient.id, clinician_id: staff.user_id },
      { limit: 1 },
    ),
  );
  if (mine.length) return { ok: true, basis: "clinician on a previous encounter" };
  return { ok: false, basis: "" };
}

export async function allergyState(db, tenantId, patientId) {
  const rows = asList(
    await db.Allergy.filter(
      { tenant_id: tenantId, patient_id: patientId },
      { sort: "-recorded_at", limit: 50 },
    ),
  ).filter((row) => row.verification !== "refuted");
  return {
    recorded: rows.length > 0,
    nka: rows.some((row) => row.nka),
    items: rows,
  };
}

export function threadNotes(rows) {
  const byRoot = new Map();
  for (const note of rows) {
    const root = note.version_of || note.id;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(note);
  }
  return [...byRoot.entries()]
    .map(([rootId, versions]) => {
      const sorted = versions.slice().sort((a, b) => (a.version || 1) - (b.version || 1));
      const live = sorted.filter((v) => v.status !== "discarded");
      return {
        rootId,
        versions: sorted,
        current: live[live.length - 1] || sorted[sorted.length - 1],
        draft: sorted.find((v) => v.status === "draft") || null,
      };
    })
    .sort(
      (a, b) =>
        new Date(b.current?.created_date || 0).getTime() -
        new Date(a.current?.created_date || 0).getTime(),
    );
}

export async function loadNote(db, staff, noteId) {
  const note = await db.ClinicalNote.get(noteId).catch(() => null);
  if (!note) throw new AccessError("That note does not exist.", "NOT_FOUND", 404);
  if (note.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ClinicalNote", noteId);
  return note;
}

export async function versionsOf(db, staff, note) {
  const root = note.version_of || note.id;
  return asList(
    await db.ClinicalNote.filter(
      { tenant_id: staff.tenant_id, $or: [{ id: root }, { version_of: root }] },
      { limit: 60 },
    ),
  );
}

export function hasNoteContent(note) {
  const sectionText = Object.values(note.sections || {}).some((v) => String(v || "").trim());
  const soap = [note.free_text, note.subjective, note.objective, note.assessment, note.plan].some(
    (v) => (v || "").trim(),
  );
  return sectionText || soap;
}