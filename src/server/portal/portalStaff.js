import "server-only";
// Reception's side of the portal: check who someone is, hand over a code, add
// or end a carer, pause access, and verify people who pre-registered.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, denyForeign, loadPatient, notFound, writeAudit } from "@/server/hospital/access";
import { forget } from "@/server/hospital/cache";
import { createPatientRecord } from "@/server/hospital/patientCreate";
import { DEFAULT_SETTING, ageOn, birthdayAt, effectiveScope } from "@/lib/portal/portalCore";
import { endForDeath, endProxy, endSessions, forgetPortal, issueCode, nameOf, notify, nowIso, portalSetting, today } from "@/server/portal/portal";

const id = z.string().min(1).max(60);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reason = z.string().trim().min(5).max(300);
const identity = z.enum(["photo_id", "known_patient"]);
const IDENTITY = { photo_id: "Photo ID seen", known_patient: "Known patient, two details checked" };

const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, action, patientId) {
  const db = context.db;
  const auth = await authorize(db, context.user, { action });
  const { patient } = await loadPatient(db, auth.staff, patientId);
  return { db, ...auth, patient };
}

const audit = (db, staff, patient, entry) =>
  writeAudit(db, staff, { resourceType: "PortalAccount", resourceId: patient.id, patientId: patient.id, patientMrn: patient.mrn || "", branchId: patient.branch_id, purpose: "patient portal", ...entry });

const by = (staff) => ({ user_id: staff.user_id, name: staff.full_name });

export const getPortalDesk = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, actor, patient } = await open(context, "portal.invite", data.patientId);
    const own = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const [links, invites, proxies, setting] = await Promise.all([
      db.PortalLink.filter({ ...own, status: { $in: ["active", "suspended"] } }, { limit: 5 }),
      db.ActivationInvite.filter({ ...own, status: "open" }, { limit: 20 }),
      db.ProxyRelationship.filter({ ...own, status: { $in: ["pending", "active"] } }, { sort: "-created_date", limit: 50 }),
      portalSetting(db, staff.tenant_id),
    ]);
    const link = asList(links)[0];
    const account = link && (await db.PortalAccount.get(link.account_id));
    const openInvites = asList(invites).filter((i) => i.expires_at > nowIso());
    await audit(db, staff, patient, { action: "read", detail: "Opened portal access" });
    return {
      canManage: actor.permissions.has("portal.manage"),
      deceased: patient.status === "deceased",
      age: ageOn(patient.birth_date, today()),
      reduce_age: setting.reduce_age,
      link: link ? { status: link.status, reason: link.status_reason, email: account.email, verified_by: link.verified_by_name, verified_at: link.verified_at } : null,
      invite: openInvites.filter((i) => i.kind === "patient").map((i) => ({ id: i.id, expires_at: i.expires_at, by: i.created_by_name }))[0] || null,
      proxies: asList(proxies).map((p) => ({
        id: p.id,
        name: p.proxy_name,
        email: p.proxy_email,
        type: p.type,
        scope: effectiveScope(p, patient.birth_date, today(), setting),
        basis: p.legal_basis,
        document_uri: actor.permissions.has("portal.manage") ? p.document_uri : "",
        valid_to: p.valid_to,
        status: p.status,
        granted_by: p.granted_by_name,
        youth_consent_at: p.youth_consent_at,
      })),
    };
  });

export const invitePatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, identity }))
  .handler(async ({ data, context }) => {
    const { db, staff, patient } = await open(context, "portal.invite", data.patientId);
    if (patient.status === "deceased") refuse("This record is closed to the portal.");
    if (ageOn(patient.birth_date, today()) === null) refuse("Add the patient's date of birth to their record first. They need it to activate.");
    if (await db.PortalLink.count({ patient_id: patient.id, status: "suspended" })) refuse("Portal access is suspended. Lift the suspension first.");
    const code = await issueCode(db, { kind: "patient", patient, identityCheck: IDENTITY[data.identity], by: by(staff) });
    await audit(db, staff, patient, { action: "invite", detail: `Portal code issued. ${IDENTITY[data.identity]}` });
    return code;
  });

export const cancelInvite = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, inviteId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, patient } = await open(context, "portal.invite", data.patientId);
    await db.ActivationInvite.updateMany({ id: data.inviteId, patient_id: patient.id, status: "open" }, { $set: { status: "cancelled" } });
    await audit(db, staff, patient, { action: "update", detail: "Portal code cancelled" });
    return { ok: true };
  });

export const addProxy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: id,
      name: z.string().trim().min(2).max(80),
      type: z.enum(["parent", "caregiver", "legal_authority"]),
      scope: z.enum(["appointments", "appointments_bills", "full"]),
      validTo: day,
      basis: z.string().trim().max(200).optional(),
      documentUri: z.string().max(400).optional(),
      checked: z.literal(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const { db, staff, actor, patient } = await open(context, "portal.invite", data.patientId);
    const age = ageOn(patient.birth_date, today());
    if (patient.status === "deceased") refuse("This record is closed to the portal.");
    if (age === null) refuse("Add the patient's date of birth to their record first.");
    if (data.validTo <= today()) refuse("Choose an end date after today.");
    if (data.type === "parent") {
      if (age >= 18) refuse("The patient is an adult. Add a caregiver instead.");
      if (data.validTo > birthdayAt(patient.birth_date, 18)) refuse("A parent's access must end by the child's 18th birthday.");
    }
    if (data.type === "caregiver" && age < 16) refuse("For a child under 16, add a parent or guardian.");
    if (data.type === "legal_authority") {
      if (!actor.permissions.has("portal.manage")) throw new AccessError("Your role cannot record legal authority.", "ROLE_DENIED");
      if (!data.basis || !data.documentUri) refuse("Name the legal document and upload a copy.");
    }
    const proxy = await db.ProxyRelationship.create({
      tenant_id: staff.tenant_id,
      branch_id: patient.branch_id || "",
      patient_id: patient.id,
      proxy_name: data.name,
      type: data.type,
      scope: data.scope,
      legal_basis: data.basis || (data.type === "parent" ? "Relationship checked by staff" : "Patient agreed in person"),
      document_uri: data.type === "legal_authority" ? data.documentUri : "",
      valid_from: today(),
      valid_to: data.validTo,
      status: "pending",
      granted_by_id: staff.user_id,
      granted_by_name: staff.full_name,
    });
    const code = await issueCode(db, { kind: "proxy", patient, proxyId: proxy.id, identityCheck: "Checked at reception", by: by(staff) });
    await audit(db, staff, patient, { action: "create", resourceType: "ProxyRelationship", resourceId: proxy.id, detail: `Proxy offered: ${data.name}, ${data.type}, ${data.scope}, until ${data.validTo}` });
    return code;
  });

async function ownProxy(db, staff, patient, proxyId) {
  const proxy = await db.ProxyRelationship.get(proxyId).catch((error) => {
    if (error?.status === 404) return null;
    throw error;
  });
  if (!proxy) throw notFound("Proxy");
  if (proxy.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ProxyRelationship", proxyId);
  if (proxy.patient_id !== patient.id) throw notFound("Proxy");
  return proxy;
}

export const removeProxy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, proxyId: id, reason }))
  .handler(async ({ data, context }) => {
    const { db, staff, actor, patient } = await open(context, "portal.invite", data.patientId);
    const proxy = await ownProxy(db, staff, patient, data.proxyId);
    if (proxy.type === "legal_authority" && !actor.permissions.has("portal.manage")) throw new AccessError("Your role cannot change legal authority.", "ROLE_DENIED");
    await endProxy(db, proxy, { by: staff.full_name, reason: data.reason });
    await audit(db, staff, patient, { action: "update", resourceType: "ProxyRelationship", resourceId: proxy.id, detail: `Proxy ended: ${proxy.proxy_name}. ${data.reason}` });
    await notify(db, { userId: proxy.proxy_user_id, email: proxy.proxy_email, tenantId: staff.tenant_id, kind: "proxy_ended", text: "The hospital has ended your access to someone's record. Call or visit if you have questions." });
    return { ok: true };
  });

// At 16 and over, in person: the young person agrees a parent may keep full access.
export const recordYouthConsent = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, proxyId: id }))
  .handler(async ({ data, context }) => {
    const { db, staff, patient } = await open(context, "portal.invite", data.patientId);
    const proxy = await ownProxy(db, staff, patient, data.proxyId);
    const setting = await portalSetting(db, staff.tenant_id);
    if (proxy.type !== "parent" || ageOn(patient.birth_date, today()) < setting.reduce_age) refuse("This applies to a parent's access once the young person is old enough.");
    await db.ProxyRelationship.update(proxy.id, { youth_consent_at: nowIso(), youth_consent_by_name: staff.full_name });
    forgetPortal(proxy.proxy_user_id);
    await audit(db, staff, patient, { action: "approve", resourceType: "ProxyRelationship", resourceId: proxy.id, detail: `Young person agreed in person to full access for ${proxy.proxy_name}` });
    return { ok: true };
  });

export const setPortalStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, status: z.enum(["suspended", "active", "deceased"]), reason }))
  .handler(async ({ data, context }) => {
    const { db, staff, patient } = await open(context, "portal.manage", data.patientId);
    if (data.status === "deceased") {
      await db.Patient.update(patient.id, { status: "deceased" });
      await endForDeath(db, patient, staff.full_name);
      await audit(db, staff, patient, { action: "close", resourceType: "Patient", detail: `Recorded as deceased. ${data.reason}` });
      return { ok: true };
    }
    const from = data.status === "active" ? "suspended" : "active";
    const links = asList(await db.PortalLink.filter({ patient_id: patient.id, tenant_id: staff.tenant_id, status: from }, { limit: 5 }));
    if (!links.length) throw notFound("Portal account");
    for (const link of links) {
      await db.PortalLink.update(link.id, { status: data.status, status_reason: data.reason });
      forgetPortal(link.user_id);
      if (data.status === "suspended") await endSessions(db, { user_id: link.user_id }, "revoked");
    }
    await audit(db, staff, patient, { action: data.status === "active" ? "reactivate" : "suspend", detail: data.reason });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// People who pre-registered online
// ---------------------------------------------------------------------------

export const listPreregistrations = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.invite" });
    const page = await db.PortalLink.filter({ tenant_id: staff.tenant_id, status: "unverified" }, { sort: "created_date", limit: 50 });
    return { items: asList(page).map((l) => ({ id: l.id, at: l.created_date, ...l.details })) };
  });

async function waiting(db, staff, linkId) {
  const link = asList(await db.PortalLink.filter({ id: linkId, tenant_id: staff.tenant_id, status: "unverified" }, { limit: 1 }))[0];
  if (!link) throw notFound("Pre-registration");
  return link;
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const findDuplicates = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ linkId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { actions: ["portal.invite", "patient.read_demographics"] });
    const { details } = await waiting(db, staff, data.linkId);
    const digits = details.phone.replace(/\D/g, "").slice(-10);
    const or = [{ birth_date: details.birth_date }, { family_name: { $regex: `^${escapeRegex(details.family_name)}$`, $options: "i" } }];
    if (digits.length >= 7) or.push({ phone: { $regex: digits } });
    const filter = { tenant_id: staff.tenant_id, status: { $ne: "deceased" }, $or: or };
    if (actor.branchIds) filter.branch_id = { $in: actor.branchIds };
    const rows = asList(await db.Patient.filter(filter, { limit: 50 }));
    const score = (p) => (p.birth_date === details.birth_date ? 2 : 0) + (p.family_name?.toLowerCase() === details.family_name.toLowerCase() ? 2 : 0) + (digits && (p.phone || "").replace(/\D/g, "").endsWith(digits) ? 1 : 0);
    return {
      items: rows.sort((a, b) => score(b) - score(a)).slice(0, 6).map((p) => ({ id: p.id, mrn: p.mrn, name: nameOf(p), birth_date: p.birth_date, phone: p.phone })),
    };
  });

export const verifyPreregistration = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ linkId: id, patientId: id.optional(), identity }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const auth = await authorize(db, context.user, { actions: data.patientId ? ["portal.invite"] : ["portal.invite", "patient.register"] });
    const { staff } = auth;
    const link = await waiting(db, staff, data.linkId);
    let patient;
    if (data.patientId) {
      ({ patient } = await loadPatient(db, staff, data.patientId));
      if (patient.status === "deceased") refuse("That record is closed.");
      const taken = await db.PortalLink.count({ patient_id: patient.id, status: { $in: ["active", "suspended"] } });
      if (taken) refuse("That record already has a portal account. Issue a new code instead.");
    } else {
      patient = await createPatientRecord(db, auth, link.details, "pre-registration verified");
    }
    await db.PortalLink.update(link.id, {
      status: "active",
      patient_id: patient.id,
      branch_id: patient.branch_id || "",
      identity_check: IDENTITY[data.identity],
      verified_by_id: staff.user_id,
      verified_by_name: staff.full_name,
      verified_at: nowIso(),
    });
    forgetPortal(link.user_id);
    await audit(db, staff, patient, { action: "approve", detail: `Pre-registration verified in person. ${IDENTITY[data.identity]}` });
    return { patientId: patient.id };
  });

export const declinePreregistration = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ linkId: id, reason }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.invite" });
    const link = await waiting(db, staff, data.linkId);
    await db.PortalLink.update(link.id, { status: "declined", status_reason: data.reason });
    forgetPortal(link.user_id);
    await writeAudit(db, staff, { action: "reject", resourceType: "PortalLink", resourceId: link.id, purpose: "patient portal", detail: `Pre-registration declined. ${data.reason}` });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Portal rules
// ---------------------------------------------------------------------------

export const getPortalRules = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    const [rows, clinics, tests] = await Promise.all([
      db.PortalSetting.filter({ tenant_id: staff.tenant_id }, { limit: 1 }),
      db.Clinic.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 100 }),
      db.LabTest.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 200 }),
    ]);
    return {
      rules: { ...DEFAULT_SETTING, ...asList(rows)[0] },
      clinics: asList(clinics).map((c) => ({ id: c.id, name: c.name })),
      tests: asList(tests).map((t) => ({ id: t.loinc_code, name: t.name })),
    };
  });

export const savePortalRules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      preregistration: z.boolean(),
      invite_hours: z.number().int().min(1).max(168),
      reduce_age: z.number().int().min(13).max(18),
      confidential_age: z.number().int().min(10).max(18),
      hide_hours: z.number().int().min(0).max(168),
      confidential_clinic_ids: z.array(z.string().max(60)).max(100),
      confidential_tests: z.array(z.string().max(60)).max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    const row = asList(await db.PortalSetting.filter({ tenant_id: staff.tenant_id }, { limit: 1 }))[0];
    const patch = { ...data, confirmed_at: nowIso(), confirmed_by_name: staff.full_name };
    if (row) await db.PortalSetting.update(row.id, patch);
    else await db.PortalSetting.create({ tenant_id: staff.tenant_id, ...patch });
    forget(`portal-setting:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "PortalSetting", resourceId: row?.id || "", detail: "Patient portal rules saved and confidential list confirmed" });
    return { ok: true };
  });
