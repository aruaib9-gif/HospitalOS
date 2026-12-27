import "server-only";
// Server side of the patient portal. Two gates, used by every portal call:
//   portalSession  is this sign-in still good (not idle, not ended elsewhere)?
//   requirePerson  may this account see this patient at all?
import { getSessionClaims } from "@/server/auth/session";
import { AccessError, asList, notFound, requestMeta, writeAudit } from "@/server/hospital/access";
import { cached, forget } from "@/server/hospital/cache";
import { mailPatientNotice } from "@/server/portal/mail";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_SETTING,
  FRESH_MINUTES,
  IDLE_MINUTES,
  NOT_AVAILABLE,
  SIGN_IN_AGAIN,
  CONFIRM_FIRST,
  effectiveScope,
  proxyLive,
} from "@/lib/portal/portalCore";

const HOLD = 15; // seconds a revoked session or proxy can still be remembered

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
export const nowIso = () => new Date().toISOString();
export const changed = (result) => Number(result?.updated ?? result?.modified_count ?? 0) > 0;
export const nameOf = (p) => [p?.given_name, p?.family_name].filter(Boolean).join(" ");

export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Values above the last full multiple are thrown away so every letter is equally likely.
export function newCode() {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = "";
  while (code.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return code;
}

const forgetPortal = (userId) => forget(`portal:${userId}`);
export { forgetPortal };

export async function portalSetting(db, tenantId) {
  const row = await cached(`portal-setting:${tenantId}`, 60, async () => asList(await db.PortalSetting.filter({ tenant_id: tenantId }, { limit: 1 }))[0] || {});
  return { ...DEFAULT_SETTING, ...row };
}

const facilityName = (db, tenantId) => cached(`portal-tenant:${tenantId}`, 300, async () => (await db.Tenant.get(tenantId)).name);

export async function authEvent(db, userId, kind, detail = "", extra = {}) {
  const meta = requestMeta();
  await db.PortalAuthEvent.create({ user_id: userId, kind, detail, ip_address: meta.ip, user_agent: meta.agent, at: nowIso(), ...extra });
}

// The full text waits behind sign-in. The email only says there is something to read.
// `send` delivers the alert another way; null leaves it in the portal only.

export async function notify(db, { userId, email, tenantId = "", kind, text, channel = "email", send = () => mailPatientNotice(email) }) {
  if (!userId) return;
  let status = "not_sent";
  if (send) {
    try {
      status = (await send())?.success === false ? "failed" : "sent";
    } catch {
      status = "failed"; // Recorded on the notice; the patient still sees it in the portal.
    }
  }
  await db.PortalNotice.create({ user_id: userId, tenant_id: tenantId, kind, text, channel, email_status: status, at: nowIso() });
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

const signInAgain = () => new AccessError(SIGN_IN_AGAIN, "SIGN_IN_AGAIN", 401);

// One row per sign-in, found by a fingerprint of its session cookie's id, so
// ending it here closes the portal even while the cookie is still good elsewhere.
export async function portalSession(db, user) {
  const claims = await getSessionClaims();
  if (!claims) throw signInAgain();
  const hash = await sha256(claims.sid || `${claims.sub}:${claims.iat}`);
  const key = `portal-session:${hash}`;
  let session = await cached(
    key,
    HOLD,
    async () => asList(await db.PortalSession.filter({ token_hash: hash }, { sort: "started_at", limit: 1 }))[0] || null,
    Boolean,
  );

  if (!session) {
    // A sign-in nobody has used here must come from a recent sign-in.
    if (Date.now() - Number(claims.iat || 0) * 1000 > FRESH_MINUTES * 60_000) throw signInAgain();
    const meta = requestMeta();
    session = await db.PortalSession.create({
      user_id: user.id, token_hash: hash, started_at: nowIso(), last_seen_at: nowIso(), ip_address: meta.ip, user_agent: meta.agent, status: "active",
    });
    await authEvent(db, user.id, "sign_in");
    return session;
  }

  if (session.status !== "active") throw signInAgain();
  const quiet = Date.now() - Date.parse(session.last_seen_at);
  if (quiet > IDLE_MINUTES * 60_000) {
    await endSessions(db, { token_hash: hash }, "idle");
    forget(key);
    throw signInAgain();
  }
  if (quiet > 60_000) {
    await db.PortalSession.update(session.id, { last_seen_at: nowIso() });
    forget(key);
  }
  return session;
}

export async function endSessions(db, query, status) {
  await db.PortalSession.updateMany({ ...query, status: "active" }, { $set: { status, ended_at: nowIso() } });
}

// "Fresh" means the password (and second step) were given in the last few minutes.
export const isFresh = (session) => Date.now() - Date.parse(session.started_at) < FRESH_MINUTES * 60_000;

export function requireFresh(portal) {
  if (!portal.fresh) throw new AccessError(CONFIRM_FIRST, "CONFIRM_FIRST");
}

// ---------------------------------------------------------------------------
// Who this account can see
// ---------------------------------------------------------------------------

export const accountOf = async (db, userId) => asList(await db.PortalAccount.filter({ user_id: userId }, { limit: 1 }))[0] || null;

async function readPeople(db, userId) {
  const account = await accountOf(db, userId);
  if (!account) return { account: null, people: [] };
  if (account.status !== "active") return { account, people: [], closed: true };

  const [linkRows, proxyRows] = await Promise.all([
    db.PortalLink.filter({ user_id: userId, status: { $in: ["active", "unverified", "suspended"] } }, { limit: 50 }),
    db.ProxyRelationship.filter({ proxy_user_id: userId, status: "active" }, { limit: 50 }),
  ]);
  const links = asList(linkRows);
  const proxies = asList(proxyRows).filter((p) => proxyLive(p, today()));
  const ids = [...new Set([...links, ...proxies].map((r) => r.patient_id).filter(Boolean))];
  const patients = Object.fromEntries((await Promise.all(ids.map((id) => db.Patient.get(id)))).map((p) => [p.id, p]));

  // The holder's own record says they have died: nothing opens, for anyone.
  if (links.some((l) => patients[l.patient_id]?.status === "deceased")) return { account, people: [], closed: true };

  const pausedAt = new Set(links.filter((l) => l.status === "suspended").map((l) => l.tenant_id));
  const people = [];
  for (const l of links) {
    const patient = patients[l.patient_id];
    people.push({
      id: l.patient_id || l.id,
      name: patient ? nameOf(patient) : nameOf(l.details),
      facility: await facilityName(db, l.tenant_id),
      tenant_id: l.tenant_id,
      mrn: patient?.mrn || "",
      birth_date: patient?.birth_date || "",
      relation: "self",
      scope: "full",
      unverified: l.status === "unverified",
      paused: l.status === "suspended",
    });
  }
  for (const p of proxies) {
    const patient = patients[p.patient_id];
    if (patient.status === "deceased") continue;
    people.push({
      id: p.patient_id,
      proxy_id: p.id,
      name: nameOf(patient),
      facility: await facilityName(db, p.tenant_id),
      tenant_id: p.tenant_id,
      mrn: patient.mrn || "",
      birth_date: patient.birth_date || "",
      relation: p.type,
      scope: effectiveScope(p, patient.birth_date, today(), await portalSetting(db, p.tenant_id)),
      valid_to: p.valid_to,
      unverified: false,
      paused: pausedAt.has(p.tenant_id),
    });
  }
  return { account, people };
}

// `live` skips the short memory: used before anything is changed.
export async function loadPortal(context, { live = false } = {}) {
  const db = context.db;
  const { user } = context;
  const session = await portalSession(db, user);
  if (live) forgetPortal(user.id);
  const { account, people, closed } = await cached(`portal:${user.id}`, HOLD, () => readPeople(db, user.id));
  if (closed) throw new AccessError(NOT_AVAILABLE, "CLOSED");
  return { db, user, session, fresh: isFresh(session), account, people };
}

export const portalActor = (portal, person) => ({
  tenant_id: person.tenant_id,
  user_id: portal.user.id,
  full_name: portal.account?.display_name || portal.user.email,
  user_email: portal.user.email,
  staff_role: person.relation === "self" ? "patient" : "proxy",
});

// Same trail as staff access. A proxy's entries always say for whom.
export function auditPortal(portal, person, entry) {
  const by = person.relation === "self" ? "" : `By proxy ${portal.account.display_name} for ${person.name}. `;
  return writeAudit(portal.db, portalActor(portal, person), {
    resourceType: "PortalRecord",
    resourceId: person.id,
    patientId: person.unverified ? "" : person.id,
    patientMrn: person.mrn,
    purpose: "patient portal",
    ...entry,
    detail: `${by}${entry.detail || ""}`,
  });
}

// Another patient's id gets the same answer as one that does not exist.
export async function requirePerson(portal, patientId) {
  const person = portal.people.find((p) => p.id === patientId && !p.paused);
  if (person) return person;
  const target = await portal.db.Patient.get(patientId).catch((error) => {
    if (error?.status === 404) return null;
    throw error;
  });
  await writeAudit(portal.db, portalActor(portal, { tenant_id: target?.tenant_id || "", relation: "self" }), {
    action: "access_denied",
    outcome: "denied",
    resourceType: "PortalRecord",
    resourceId: patientId,
    patientId: target?.id || "",
    patientMrn: target?.mrn || "",
    purpose: "patient portal",
    detail: "Portal account asked for a record it is not linked to",
  });
  throw notFound("Record");
}

// ---------------------------------------------------------------------------
// Codes and proxies, shared by reception and by patients
// ---------------------------------------------------------------------------

// Returns the code once. Only its fingerprint is stored.
export async function issueCode(db, { kind, patient, proxyId = "", identityCheck = "", by }) {
  const setting = await portalSetting(db, patient.tenant_id);
  const code = newCode();
  await db.ActivationInvite.updateMany({ patient_id: patient.id, kind, proxy_id: proxyId, status: "open" }, { $set: { status: "cancelled" } });
  const expiresAt = new Date(Date.now() + setting.invite_hours * 3_600_000).toISOString();
  await db.ActivationInvite.create({
    tenant_id: patient.tenant_id,
    branch_id: patient.branch_id || "",
    patient_id: patient.id,
    kind,
    proxy_id: proxyId,
    code_hash: await sha256(code),
    status: "open",
    attempts: 0,
    expires_at: expiresAt,
    identity_check: identityCheck,
    created_by_user_id: by.user_id,
    created_by_name: by.name,
  });
  return { code, expires_at: expiresAt };
}

export async function endProxy(db, proxy, { by, reason }) {
  await db.ProxyRelationship.update(proxy.id, { status: "ended", ended_at: nowIso(), ended_by_name: by, ended_reason: reason });
  await db.ActivationInvite.updateMany({ patient_id: proxy.patient_id, proxy_id: proxy.id, status: "open" }, { $set: { status: "cancelled" } });
  if (!proxy.proxy_user_id) return;
  forgetPortal(proxy.proxy_user_id);
  await authEvent(db, proxy.proxy_user_id, "proxy_ended", reason, { tenant_id: proxy.tenant_id, patient_id: proxy.patient_id });
}

// A death ends sign-in and every proxy. The hospital record itself is kept.
export async function endForDeath(db, patient, by) {
  const [links, proxies] = await Promise.all([
    db.PortalLink.filter({ patient_id: patient.id, status: { $in: ["active", "suspended"] } }, { limit: 20 }),
    db.ProxyRelationship.filter({ patient_id: patient.id, status: { $in: ["active", "pending"] } }, { limit: 50 }),
  ]);
  for (const proxy of asList(proxies)) await endProxy(db, proxy, { by, reason: "Access ended" });
  await db.ActivationInvite.updateMany({ patient_id: patient.id, status: "open" }, { $set: { status: "cancelled" } });
  for (const link of asList(links)) {
    await db.PortalAccount.update(link.account_id, { status: "deceased", status_at: nowIso() });
    await db.PortalLink.update(link.id, { status: "closed", status_reason: "Deceased" });
    const managed = asList(await db.ProxyRelationship.filter({ proxy_user_id: link.user_id, status: "active" }, { limit: 50 }));
    for (const proxy of managed) await endProxy(db, proxy, { by, reason: "Access ended" });
    await endSessions(db, { user_id: link.user_id }, "revoked");
    forgetPortal(link.user_id);
  }
}
