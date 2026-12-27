import "server-only";
// Credentialing: the licence and certificate record behind every clinical
// signature, and the dashboard that keeps it current.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import { ROLE_MAP } from "@/lib/hospital/rbac";
import {
  BODY_BY_ROLE,
  CERT_LIBRARY,
  LICENCE_TONE,
  addDays,
  ensureWorkforceSeed,
  licenceState,
  loadCredentialIndex,
  staffRoleMap,
  todayStr,
  workforceSetting,
} from "@/server/hospital/workforce";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

async function staffOr404(db, staffId, tenantId) {
  const staff = await db.StaffProfile.get(staffId).catch(() => null);
  if (!staff || staff.tenant_id !== tenantId) {
    throw Object.assign(new Error("Staff member not found."), { status: 404 });
  }
  return staff;
}

// Recording a licence or certificate: anyone may record their own, another
// person's needs the credentialing permission. This mirrors the button the
// credential file already shows, so a save never fails on a rule the screen
// said was satisfied.
function requireManage(actor, person, staff) {
  const self = person.user_id && person.user_id === staff.user_id;
  if (self || actor.permissions.has("credential.manage")) return;
  throw new AccessError(
    "Your role cannot record credentials for other staff. Ask the credentialing officer.",
    "ROLE_DENIED",
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export const getCredentialingDashboard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "workforce.view" });
    await ensureWorkforceSeed(db, staff.tenant_id);

    const [profiles, roles, units, bodies, setting] = await Promise.all([
      db.StaffProfile.filter({ tenant_id: staff.tenant_id }, { sort: "full_name", limit: 300 }),
      staffRoleMap(db, staff.tenant_id),
      db.Department.filter({ tenant_id: staff.tenant_id }, { limit: 100 }),
      db.ProfessionalBody.filter({ tenant_id: staff.tenant_id }, { limit: 40 }),
      workforceSetting(db, staff.tenant_id),
    ]);

    const people = asList(profiles).filter((p) => p.is_active !== false);
    const index = await loadCredentialIndex(db, staff.tenant_id, people.map((p) => p.id));
    const today = todayStr();
    const alertDays = (setting.expiry_alert_days || [90, 60, 30, 7]).map(Number);
    const horizon = Math.max(...alertDays, 30);

    const rows = people.map((person) => {
      const role = roles.get(person.id)?.role_key || "";
      const body = BODY_BY_ROLE[role] || "";
      const entry = index.get(person.id) || { licences: [], certifications: [] };
      const licence = (entry.licences || [])
        .filter((l) => !body || l.body_code === body)
        .sort((a, b) => String(b.expiry_date).localeCompare(String(a.expiry_date)))[0];
      const state = licence
        ? licenceState(licence, { date: today, graceDays: Number(setting.licence_grace_days) || 0 })
        : { state: "missing", daysLeft: null, label: "No licence on file" };
      const expiringCerts = (entry.certifications || []).filter((c) => {
        if (!c.expiry_date) return false;
        const days = Math.round(
          (new Date(`${c.expiry_date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000,
        );
        return days <= horizon;
      });
      return {
        id: person.id,
        user_id: person.user_id || "",
        full_name: person.full_name,
        user_email: person.user_email,
        phone: person.phone || "",
        role_key: role,
        role_name: ROLE_MAP[role]?.name || role || "No role",
        body_code: body,
        grade: person.grade || "",
        specialty: person.specialty || "",
        unit_name: asList(units).find((u) => u.id === person.home_unit_id)?.name || "",
        licence_id: licence?.id || "",
        licence_number: licence?.licence_number || person.licence_number || "",
        expiry_date: licence?.expiry_date || person.licence_expiry || "",
        verification: licence?.status || (person.licence_expiry ? "legacy" : "none"),
        days_left: state.daysLeft,
        state: state.state,
        state_label: state.label,
        tone: LICENCE_TONE[state.state] || "neutral",
        certification_count: (entry.certifications || []).length,
        expiring_certifications: expiringCerts.length,
        alert: state.state !== "valid" || expiringCerts.length > 0,
      };
    });

    const byUnit = {};
    for (const row of rows) {
      const key = row.unit_name || "Unassigned";
      byUnit[key] = byUnit[key] || { unit: key, valid: 0, expiring: 0, expired: 0, missing: 0 };
      if (["valid", "not_required"].includes(row.state)) byUnit[key].valid += 1;
      else if (row.state === "expiring" || row.state === "grace") byUnit[key].expiring += 1;
      else if (row.state === "missing") byUnit[key].missing += 1;
      else byUnit[key].expired += 1;
    }

    return {
      rows,
      units: Object.values(byUnit),
      bodies: asList(bodies),
      certifications: CERT_LIBRARY,
      setting: {
        licence_enforcement: setting.licence_enforcement,
        licence_grace_days: Number(setting.licence_grace_days) || 0,
        expiry_alert_days: alertDays,
      },
      canManage: actor.permissions.has("credential.manage"),
      counts: {
        total: rows.length,
        expiring: rows.filter((r) => ["expiring", "grace"].includes(r.state)).length,
        expired: rows.filter((r) => ["expired", "suspended"].includes(r.state)).length,
        unverified: rows.filter((r) => r.state === "unverified").length,
        missing: rows.filter((r) => r.state === "missing").length,
      },
      today,
    };
  });

// ---------------------------------------------------------------------------
// One person's credential file
// ---------------------------------------------------------------------------

export const getStaffCredentials = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ staffId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "workforce.view" });
    const person = await staffOr404(db, data.staffId, staff.tenant_id);

    // A colleague's licence documents are never visible to other staff: only
    // credentialing, management, or the person themselves.
    const self = person.user_id && person.user_id === staff.user_id;
    const allowed =
      self ||
      ["credential.view", "credential.verify", "credential.manage"].some((p) =>
        actor.permissions.has(p),
      );
    if (!allowed) {
      throw Object.assign(new Error("You can only open your own credential file."), { status: 403 });
    }

    // The regulator list is what the add-licence form is built from: seed it here
    // so a credential file opened first still offers every professional body.
    await ensureWorkforceSeed(db, staff.tenant_id);

    const [licences, certs, documents, events, roles, units, bodies, setting] = await Promise.all([
      db.StaffLicence.filter({ tenant_id: staff.tenant_id, staff_id: person.id }, { sort: "-expiry_date", limit: 60 }),
      db.StaffCertification.filter({ tenant_id: staff.tenant_id, staff_id: person.id }, { limit: 60 }),
      db.CredentialDocument.filter({ tenant_id: staff.tenant_id, staff_id: person.id }, { sort: "-uploaded_at", limit: 60 }),
      db.VerificationEvent.filter({ tenant_id: staff.tenant_id, staff_id: person.id }, { sort: "-at", limit: 60 }),
      staffRoleMap(db, staff.tenant_id),
      db.Department.filter({ tenant_id: staff.tenant_id }, { limit: 100 }),
      db.ProfessionalBody.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 40 }),
      workforceSetting(db, staff.tenant_id),
    ]);

    const role = roles.get(person.id)?.role_key || "";
    const today = todayStr();
    const licenceRows = asList(licences).map((l) => {
      const state = licenceState(l, { date: today, graceDays: Number(setting.licence_grace_days) || 0 });
      return { ...l, state: state.state, state_label: state.label, tone: LICENCE_TONE[state.state] || "neutral" };
    });

    return {
      person: {
        id: person.id,
        full_name: person.full_name,
        user_email: person.user_email,
        phone: person.phone || "",
        employee_number: person.employee_number || "",
        grade: person.grade || "",
        specialty: person.specialty || "",
        home_unit_id: person.home_unit_id || "",
        role_key: role,
        role_name: ROLE_MAP[role]?.name || role || "No role",
        required_body: BODY_BY_ROLE[role] || "",
        is_active: person.is_active !== false,
      },
      licences: licenceRows,
      certifications: asList(certs).map((c) => ({
        ...c,
        tone: c.status === "expired" || (c.expiry_date && c.expiry_date < today) ? "danger" : c.status === "verified" ? "success" : "warning",
      })),
      documents: asList(documents),
      events: asList(events),
      bodies: asList(bodies),
      units: asList(units).map((u) => ({ id: u.id, name: u.name })),
      certificationsLibrary: CERT_LIBRARY,
      canVerify: actor.permissions.has("credential.verify"),
      canManage: actor.permissions.has("credential.manage") || self,
      graceDays: Number(setting.licence_grace_days) || 0,
      today,
    };
  });

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export const saveLicence = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      staffId: z.string().min(1),
      bodyCode: z.string().min(2).max(20),
      licenceType: z.string().max(60).optional(),
      licenceNumber: z.string().min(2).max(60),
      specialistRegistration: z.string().max(120).optional(),
      issueDate: dateStr.optional(),
      expiryDate: dateStr,
      renewalInProgress: z.boolean().optional(),
      renewalProofUri: z.string().max(400).optional(),
      notes: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "workforce.view" });
    const person = await staffOr404(db, data.staffId, staff.tenant_id);
    requireManage(actor, person, staff);
    const roles = await staffRoleMap(db, staff.tenant_id);
    const body = asList(
      await db.ProfessionalBody.filter(
        { tenant_id: staff.tenant_id, code: data.bodyCode },
        { limit: 1 },
      ),
    )[0];
    const setting = await workforceSetting(db, staff.tenant_id);

    const payload = {
      tenant_id: staff.tenant_id,
      staff_id: person.id,
      user_id: person.user_id || "",
      staff_name: person.full_name,
      staff_role: roles.get(person.id)?.role_key || "",
      body_code: data.bodyCode,
      body_name: body?.name || data.bodyCode,
      licence_type: data.licenceType || body?.licence_label || "Practising licence",
      licence_number: data.licenceNumber.trim(),
      specialist_registration: data.specialistRegistration || "",
      issue_date: data.issueDate || "",
      expiry_date: data.expiryDate,
      renewal_in_progress: !!data.renewalInProgress,
      renewal_proof_uri: data.renewalProofUri || "",
      grace_until:
        data.renewalInProgress && Number(setting.licence_grace_days) > 0
          ? addDays(data.expiryDate, Number(setting.licence_grace_days))
          : "",
      notes: data.notes || "",
    };

    let saved;
    if (data.id) {
      const existing = await db.StaffLicence.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw Object.assign(new Error("Licence not found."), { status: 404 });
      }
      // Editing the number or the expiry invalidates an earlier verification.
      const changed =
        existing.licence_number !== payload.licence_number ||
        existing.expiry_date !== payload.expiry_date;
      saved = await db.StaffLicence.update(existing.id, {
        ...payload,
        ...(changed ? { status: "unverified", verification_method: "none", verified_by_id: "", verified_by_name: "", verified_at: "" } : {}),
      });
    } else {
      saved = await db.StaffLicence.create({ ...payload, status: "unverified" });
      await db.StaffProfile.update(person.id, {
        professional_body: data.bodyCode,
        licence_number: payload.licence_number,
        licence_expiry: payload.expiry_date,
      });
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StaffLicence",
      resourceId: saved.id,
      detail: `${payload.body_code} licence ${payload.licence_number} for ${person.full_name}, expiring ${payload.expiry_date}`,
    });
    return saved;
  });

export const saveCertification = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      staffId: z.string().min(1),
      code: z.string().min(2).max(24),
      name: z.string().min(2).max(80),
      issuer: z.string().max(120).optional(),
      issuedDate: dateStr.optional(),
      expiryDate: dateStr.optional(),
      notes: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "workforce.view" });
    const person = await staffOr404(db, data.staffId, staff.tenant_id);
    requireManage(actor, person, staff);

    const payload = {
      tenant_id: staff.tenant_id,
      staff_id: person.id,
      user_id: person.user_id || "",
      staff_name: person.full_name,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      issuer: data.issuer || "",
      issued_date: data.issuedDate || "",
      expiry_date: data.expiryDate || "",
      notes: data.notes || "",
    };

    let saved;
    if (data.id) {
      const existing = await db.StaffCertification.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw Object.assign(new Error("Certification not found."), { status: 404 });
      }
      saved = await db.StaffCertification.update(existing.id, payload);
    } else {
      saved = await db.StaffCertification.create({ ...payload, status: "unverified" });
    }
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StaffCertification",
      resourceId: saved.id,
      detail: `${payload.code} recorded for ${person.full_name}`,
    });
    return saved;
  });

export const verifyCredential = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      subjectType: z.enum(["licence", "certification"]),
      subjectId: z.string().min(1),
      method: z.enum(["regulator_portal", "sighted_original", "employer_letter"]),
      outcome: z.enum(["verified", "rejected", "revoked"]),
      note: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "credential.verify" });
    const entity =
      data.subjectType === "licence" ? db.StaffLicence : db.StaffCertification;
    const record = await entity.get(data.subjectId).catch(() => null);
    if (!record || record.tenant_id !== staff.tenant_id) {
      throw Object.assign(new Error("That credential was not found."), { status: 404 });
    }

    const at = new Date().toISOString();
    const status = data.outcome === "verified" ? "verified" : "unverified";
    await entity.update(record.id, {
      status,
      verification_method: data.method,
      verified_by_id: staff.user_id,
      verified_by_name: staff.full_name,
      verified_at: at,
      ...(data.subjectType === "licence" ? { verification_note: data.note || "" } : {}),
    });

    await db.VerificationEvent.create({
      tenant_id: staff.tenant_id,
      staff_id: record.staff_id,
      staff_name: record.staff_name,
      subject_type: data.subjectType,
      subject_id: record.id,
      subject_label: record.body_code
        ? `${record.body_code} ${record.licence_number}`
        : `${record.code} ${record.name}`,
      outcome: data.outcome,
      method: data.method,
      note: data.note || "",
      actor_id: staff.user_id,
      actor_name: staff.full_name,
      at,
    });

    await writeAudit(db, staff, {
      action: "verify",
      resourceType: data.subjectType === "licence" ? "StaffLicence" : "StaffCertification",
      resourceId: record.id,
      detail: `${data.outcome} via ${data.method}${data.note ? ` — ${data.note}` : ""}`,
    });

    return { ok: true };
  });

export const addCredentialDocument = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      staffId: z.string().min(1),
      kind: z.enum(["licence", "certificate", "renewal_proof", "identity"]),
      fileUri: z.string().min(3).max(400),
      fileName: z.string().max(160),
      fileType: z.string().max(80).optional(),
      licenceId: z.string().max(60).optional(),
      certificationId: z.string().max(60).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "workforce.view" });
    const person = await staffOr404(db, data.staffId, staff.tenant_id);
    const self = person.user_id && person.user_id === staff.user_id;
    if (!self && !actor.permissions.has("credential.manage")) {
      throw Object.assign(new Error("You can only upload to your own credential file."), { status: 403 });
    }

    const saved = await db.CredentialDocument.create({
      tenant_id: staff.tenant_id,
      staff_id: person.id,
      licence_id: data.licenceId || "",
      certification_id: data.certificationId || "",
      kind: data.kind,
      file_uri: data.fileUri,
      file_name: data.fileName,
      file_type: data.fileType || "",
      // The platform stores the file privately; scanning is recorded as pending
      // until a reviewer marks the document sighted.
      scan_status: "pending",
      uploaded_by_id: staff.user_id,
      uploaded_by_name: staff.full_name,
      uploaded_at: new Date().toISOString(),
    });

    if (data.kind === "renewal_proof" && data.licenceId) {
      await db.StaffLicence.update(data.licenceId, {
        renewal_proof_uri: data.fileUri,
        renewal_in_progress: true,
      });
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "CredentialDocument",
      resourceId: saved.id,
      detail: `${data.kind} document uploaded for ${person.full_name}`,
    });
    return saved;
  });

export const saveProfessionalBody = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      code: z.string().min(2).max(20),
      name: z.string().min(3).max(120),
      licenceLabel: z.string().max(60).optional(),
      portalUrl: z.string().max(200).optional(),
      appliesTo: z.array(z.string().max(40)).max(20).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "workforce.settings" });
    const payload = {
      tenant_id: staff.tenant_id,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      licence_label: data.licenceLabel || "Practising licence",
      portal_url: data.portalUrl || "",
      applies_to: data.appliesTo || [],
      is_active: data.isActive !== false,
    };
    if (data.id) {
      const existing = await db.ProfessionalBody.get(data.id).catch(() => null);
      if (!existing || existing.tenant_id !== staff.tenant_id) {
        throw Object.assign(new Error("Professional body not found."), { status: 404 });
      }
      return db.ProfessionalBody.update(existing.id, payload);
    }
    return db.ProfessionalBody.create(payload);
  });