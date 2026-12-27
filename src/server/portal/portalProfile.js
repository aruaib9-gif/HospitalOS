import "server-only";
// Contact details, health information sent for review, message choices, consents.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { CONSENT_TEXTS, SHARE_SCOPES } from "@/lib/portal/consentText";
import { canText, connectedChannels, preferenceOf, sendSms } from "@/server/portal/message";
import { managesProfile } from "@/lib/portal/portalCore";
import { auditPortal, authEvent, changed, forgetPortal, loadPortal, notify, nowIso, requireFresh, requirePerson, sha256, today } from "@/server/portal/portal";

const id = z.string().min(1).max(60);
const short = z.string().trim().max(120);
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Check the phone number.");
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};
const MAX_CODE_TRIES = 5;

async function open(context, patientId, { manage = false } = {}) {
  const portal = await loadPortal(context, { live: manage });
  const person = await requirePerson(portal, patientId);
  if (person.unverified || person.scope !== "full") throw notFound("Record");
  if (manage && !managesProfile(person)) throw new AccessError("Only the patient can change this.", "REFUSED");
  return { portal, db: portal.db, person };
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

const DETAILS = {
  address_line: short,
  city: short,
  state: short,
  next_of_kin_name: short,
  next_of_kin_phone: phone.or(z.literal("")),
  next_of_kin_relationship: short,
  emergency_contact_name: short,
  emergency_contact_phone: phone.or(z.literal("")),
  preferred_language: z.enum(["", "en", "pcm", "yo", "ha", "ig"]),
};

export const getProfile = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId);
    const own = { tenant_id: person.tenant_id, patient_id: person.id };
    const [patient, allergies, sent] = await Promise.all([
      db.Patient.get(person.id),
      db.Allergy.filter(own, { sort: "-recorded_at", limit: 50 }),
      db.PatientSubmission.filter({ ...own, kind: { $in: ["allergy", "other_health"] } }, { sort: "-submitted_at", limit: 10 }),
    ]);
    const recorded = asList(allergies).filter((a) => a.verification !== "refuted");
    const listed = recorded.filter((a) => !a.nka);
    const named = new Set(listed.map((a) => a.substance.toLowerCase()));
    await auditPortal(portal, person, { action: "read", detail: "Opened profile" });
    return {
      can_edit: managesProfile(person),
      fixed: {
        name: person.name,
        birth_date: patient.birth_date || "",
        sex: patient.sex || "",
        mrn: patient.mrn,
        payer_type: patient.payer_type || "self_pay",
        hmo_name: patient.hmo_name || "",
        hmo_member_number: patient.hmo_member_number || "",
      },
      phone: patient.phone || "",
      phone_online: canText(),
      email: person.relation === "self" ? portal.user.email : "",
      details: Object.fromEntries(Object.keys(DETAILS).map((key) => [key, patient[key] || ""])),
      allergies: [
        ...listed.map((a) => ({ id: a.id, name: a.substance, reaction: a.reaction || "" })),
        ...(patient.allergies || []).filter((name) => name && !named.has(name.toLowerCase())).map((name) => ({ id: name, name, reaction: "" })),
      ],
      no_allergies: !listed.length && recorded.some((a) => a.nka),
      sent: asList(sent).map((s) => ({ id: s.id, text: s.kind === "allergy" ? `Allergy: ${s.substance}` : s.text, at: s.submitted_at, status: s.status })),
    };
  });

export const saveProfile = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, details: z.object(DETAILS) }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { manage: true });
    const patient = await db.Patient.get(person.id);
    const patch = Object.fromEntries(Object.entries(data.details).filter(([key, value]) => (patient[key] || "") !== value));
    if (!Object.keys(patch).length) return { ok: true };
    await db.Patient.update(person.id, patch);
    await auditPortal(portal, person, { action: "update", resourceType: "Patient", detail: `Changed online: ${Object.keys(patch).join(", ").replace(/_/g, " ")}` });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// A new phone number is saved only after a code sent to it comes back
// ---------------------------------------------------------------------------

export const startPhoneChange = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, phone }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { manage: true });
    requireFresh(portal);
    if (!canText()) refuse("We cannot send codes to phones yet. Please change your number at reception.");
    const since = new Date(Date.now() - 86_400_000).toISOString();
    if ((await db.PhoneChange.count({ user_id: portal.user.id, created_date: { $gte: since } })) >= 3) refuse("Too many codes today. Try again tomorrow, or change it at reception.");
    const row = await db.PhoneChange.create({ tenant_id: person.tenant_id, patient_id: person.id, user_id: portal.user.id, phone: data.phone, status: "open", attempts: 0, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    await db.PhoneChange.update(row.id, { code_hash: await sha256(`${row.id}:${code}`) });
    const result = await sendSms({ to: data.phone, text: `${code} is your patient portal code. It works for 10 minutes. Do not share it.` });
    if (result?.success === false) refuse("The code could not be sent. Check the number and try again.");
    return { changeId: row.id };
  });

export const confirmPhoneChange = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, changeId: id, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6 numbers.") }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { manage: true });
    const wrong = "That code is not right or has expired.";
    const live = { id: data.changeId, user_id: portal.user.id, patient_id: person.id, status: "open", expires_at: { $gt: nowIso() } };
    // The try is counted before the code is looked at, so guesses sent together all count.
    if (!changed(await db.PhoneChange.updateMany({ ...live, attempts: { $lt: MAX_CODE_TRIES } }, { $inc: { attempts: 1 } }))) refuse(wrong);
    const row = await db.PhoneChange.get(data.changeId);
    if (row.code_hash !== (await sha256(`${row.id}:${data.code}`))) refuse(wrong);
    if (!changed(await db.PhoneChange.updateMany(live, { $set: { status: "done" } }))) refuse(wrong);

    const old = (await db.Patient.get(person.id)).phone;
    await db.Patient.update(person.id, { phone: row.phone });
    await auditPortal(portal, person, { action: "update", resourceType: "Patient", detail: "Phone number changed online after a code was confirmed" });
    if (person.relation === "self") {
      // Slice 0 recovery rule: private tests hide for a while after a contact change.
      await db.PortalAccount.update(portal.account.id, { contact_changed_at: nowIso() });
      forgetPortal(portal.user.id);
    }
    await authEvent(db, portal.user.id, "phone_changed", "", { tenant_id: person.tenant_id, patient_id: person.id });
    await notify(db, { userId: portal.user.id, email: portal.user.email, tenantId: person.tenant_id, kind: "phone_changed", text: `The phone number for ${person.name} was changed. If this was not you, call the hospital now.` });
    if (old && canText()) await sendSms({ to: old, text: "Your hospital phone number was changed. If this was not you, call the hospital now." }).catch((error) => console.error("old number not told", error));
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Sent to staff. Nothing here touches the clinical record.
// ---------------------------------------------------------------------------

export const sendSubmission = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("allergy"), patientId: id, substance: z.string().trim().min(2).max(120), reaction: z.string().trim().max(200) }),
      z.object({ kind: z.literal("other_health"), patientId: id, text: z.string().trim().min(5).max(600) }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const { patientId, ...fields } = data;
    const { portal, db, person } = await open(context, patientId);
    const own = { tenant_id: person.tenant_id, patient_id: person.id };
    if ((await db.PatientSubmission.count({ ...own, status: "submitted" })) >= 10) refuse("The hospital is still looking at what you sent. Please call if it is urgent.");
    const row = await db.PatientSubmission.create({ ...own, ...fields, status: "submitted", submitted_by_id: portal.user.id, submitted_by_name: portal.account.display_name, submitted_by_relation: person.relation, submitted_at: nowIso() });
    await auditPortal(portal, person, { action: "create", resourceType: "PatientSubmission", resourceId: row.id, detail: `Sent for review: ${data.kind.replace(/_/g, " ")}` });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Privacy and consent
// ---------------------------------------------------------------------------

const consentRows = async (db, person) => asList(await db.ConsentRecord.filter({ tenant_id: person.tenant_id, patient_id: person.id }, { sort: "-at", limit: 200 }));

const record = (portal, person, fields) =>
  portal.db.ConsentRecord.create({
    tenant_id: person.tenant_id,
    patient_id: person.id,
    version: CONSENT_TEXTS[fields.kind].version,
    channel: "portal",
    by_user_id: portal.user.id,
    by_name: portal.account.display_name,
    by_relation: person.relation,
    at: nowIso(),
    ...fields,
  });

export const getPrivacy = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId);
    const [preference, rows] = await Promise.all([
      preferenceOf(db, person.tenant_id, person.id),
      consentRows(db, person),
    ]);
    const latest = (kind) => rows.find((r) => r.kind === kind);
    const current = (kind) => latest(kind)?.version === CONSENT_TEXTS[kind].version;
    const withdrawn = new Set(rows.map((r) => r.withdraws_id).filter(Boolean));
    await auditPortal(portal, person, { action: "read", detail: "Opened privacy and consent" });
    return {
      can_edit: managesProfile(person),
      connected: [...connectedChannels()],
      preference: Object.fromEntries(["whatsapp", "sms", "email", "reminders", "marketing"].map((key) => [key, preference[key]])),
      terms: current("portal_terms"),
      notice: current("privacy_notice"),
      research: latest("research")?.decision === "given",
      sharing: rows.filter((r) => r.kind === "sharing" && r.decision === "given" && !withdrawn.has(r.id) && r.valid_to >= today()).map((r) => ({ id: r.id, recipient: r.recipient, scope: r.scope, valid_to: r.valid_to })),
      history: rows.slice(0, 20).map((r) => ({ id: r.id, kind: r.kind, decision: r.decision, recipient: r.recipient || "", version: r.version, by: r.by_name, at: r.at })),
    };
  });

export const savePreferences = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, preference: z.object({ whatsapp: z.boolean(), sms: z.boolean(), email: z.boolean(), reminders: z.boolean(), marketing: z.boolean() }) }))
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { manage: true });
    const before = await preferenceOf(db, person.tenant_id, person.id);
    const patch = { ...data.preference, updated_by_name: portal.account.display_name };
    if (before.id) await db.PatientPreference.update(before.id, patch);
    else await db.PatientPreference.create({ tenant_id: person.tenant_id, patient_id: person.id, ...patch });
    if (before.marketing !== patch.marketing) await record(portal, person, { kind: "marketing", decision: patch.marketing ? "given" : "withdrawn" });
    await auditPortal(portal, person, { action: "update", resourceType: "PatientPreference", detail: `Message choices: ${Object.entries(data.preference).filter(([, on]) => on).map(([key]) => key).join(", ") || "portal only"}` });
    return { ok: true };
  });

export const saveConsent = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.enum(["portal_terms", "privacy_notice"]), patientId: id }),
      z.object({ kind: z.literal("research"), patientId: id, on: z.boolean() }),
      z.object({ kind: z.literal("sharing"), patientId: id, recipient: z.string().trim().min(3).max(120), scope: z.array(z.enum(Object.keys(SHARE_SCOPES))).min(1).max(4), validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
      z.object({ kind: z.literal("stop_sharing"), patientId: id, consentId: id }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const { portal, db, person } = await open(context, data.patientId, { manage: true });
    let fields;
    if (data.kind === "portal_terms") fields = { kind: data.kind, decision: "accepted" };
    if (data.kind === "privacy_notice") fields = { kind: data.kind, decision: "acknowledged" };
    if (data.kind === "research") fields = { kind: data.kind, decision: data.on ? "given" : "withdrawn" };
    if (data.kind === "sharing") {
      if (data.validTo <= today()) refuse("Choose an end date after today.");
      fields = { kind: "sharing", decision: "given", recipient: data.recipient, scope: data.scope, valid_to: data.validTo };
    }
    if (data.kind === "stop_sharing") {
      const given = (await consentRows(db, person)).find((r) => r.id === data.consentId && r.kind === "sharing" && r.decision === "given");
      if (!given) throw notFound("Consent");
      fields = { kind: "sharing", decision: "withdrawn", recipient: given.recipient, scope: given.scope, withdraws_id: given.id };
    }
    const row = await record(portal, person, fields);
    await auditPortal(portal, person, { action: "create", resourceType: "ConsentRecord", resourceId: row.id, detail: `${CONSENT_TEXTS[fields.kind].title}: ${fields.decision}${fields.recipient ? `, ${fields.recipient}` : ""}` });
    return { ok: true };
  });
