import "server-only";
// What a signed-in patient or proxy can do. Every call starts with loadPortal
// and names a person only through requirePerson.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { cached, forget } from "@/server/hospital/cache";
import { ageOn, effectiveScope, sensitiveHidden, shapeRecord } from "@/lib/portal/portalCore";
import {
  auditPortal,
  authEvent,
  endProxy,
  endSessions,
  forgetPortal,
  issueCode,
  loadPortal,
  notify,
  nowIso,
  portalSetting,
  requireFresh,
  requirePerson,
  today,
} from "@/server/portal/portal";

const id = z.string().min(1).max(60);

export const getPortalHome = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const portal = await loadPortal(context);
    const notices = portal.account ? asList(await portal.db.PortalNotice.filter({ user_id: portal.user.id }, { sort: "-at", limit: 5 })) : [];
    return {
      name: portal.account?.display_name || "",
      people: portal.people.map(({ id: personId, name, facility, relation, scope, valid_to: validTo, proxy_id: proxyId, unverified, paused }) => ({ id: personId, name, facility, relation, scope, valid_to: validTo, proxy_id: proxyId, unverified, paused })),
      notices: notices.map((n) => ({ id: n.id, text: n.text, at: n.at })),
    };
  });

// Sent while the person is using the page, so reading is not mistaken for leaving.
export const keepAlive = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    await loadPortal(context);
    return { ok: true };
  });

export const getPersonRecord = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const portal = await loadPortal(context);
    const { db } = portal;
    const person = await requirePerson(portal, data.patientId);
    const setting = await portalSetting(db, person.tenant_id);
    const raw = { encounters: [], appointments: [], orders: [] };
    let clinicNames = [];

    if (!person.unverified) {
      const own = { tenant_id: person.tenant_id, patient_id: person.id };
      const [appointments, encounters, clinics] = await Promise.all([
        db.Appointment.filter(own, { sort: "-scheduled_at", limit: 100 }),
        db.Encounter.filter(own, { sort: "-created_date", limit: 100 }),
        setting.confidential_clinic_ids.length
          ? cached(`portal-clinics:${person.tenant_id}`, 60, () => db.Clinic.filter({ tenant_id: person.tenant_id, id: { $in: setting.confidential_clinic_ids } }, { limit: 100 }))
          : [],
      ]);
      Object.assign(raw, { appointments: asList(appointments), encounters: asList(encounters) });
      clinicNames = asList(clinics).map((c) => c.name);
    }

    const record = shapeRecord(person, raw, {
      day: today(),
      setting,
      clinicNames,
      fresh: portal.fresh,
      hideSensitive: sensitiveHidden(portal.account, setting, Date.now()),
    });
    await auditPortal(portal, person, { action: "read", detail: `Opened portal record (${person.scope})` });
    return { ...record, appointments: record.appointments.slice(0, 20), visits: record.visits.slice(0, 20) };
  });

// ---------------------------------------------------------------------------
// People who can see my record
// ---------------------------------------------------------------------------

export const getMyProxies = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const portal = await loadPortal(context);
    const mine = portal.people.filter((p) => p.relation === "self" && !p.unverified && !p.paused);
    const rows = mine.length
      ? asList(await portal.db.ProxyRelationship.filter({ patient_id: { $in: mine.map((p) => p.id) }, status: { $in: ["pending", "active"] } }, { sort: "-created_date", limit: 50 }))
      : [];
    const settings = Object.fromEntries(await Promise.all([...new Set(rows.map((r) => r.tenant_id))].map(async (t) => [t, await portalSetting(portal.db, t)])));
    const owner = (r) => mine.find((p) => p.id === r.patient_id);
    return {
      fresh: portal.fresh,
      proxies: rows
        .filter((r) => r.valid_to >= today())
        .map((r) => ({
          id: r.id,
          name: r.proxy_name,
          type: r.type,
          scope: effectiveScope(r, owner(r).birth_date, today(), settings[r.tenant_id]),
          valid_to: r.valid_to,
          status: r.status,
        })),
      canShare: mine.filter((p) => p.birth_date && ageOn(p.birth_date, today()) >= 16).map((p) => ({ id: p.id, facility: p.facility })),
    };
  });

export const shareAccess = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, name: z.string().trim().min(2).max(80), scope: z.enum(["appointments", "appointments_bills", "full"]), validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const portal = await loadPortal(context, { live: true });
    const { db, account, user } = portal;
    const person = await requirePerson(portal, data.patientId);
    if (person.relation !== "self" || person.unverified) throw notFound("Record");
    requireFresh(portal);
    if (!person.birth_date || ageOn(person.birth_date, today()) < 16) throw new AccessError("Please ask at reception to do this.", "REFUSED");
    if (data.validTo <= today()) throw new AccessError("Choose an end date after today.", "REFUSED", 400);

    const patient = await db.Patient.get(person.id);
    const proxy = await db.ProxyRelationship.create({
      tenant_id: person.tenant_id,
      branch_id: patient.branch_id || "",
      patient_id: person.id,
      proxy_name: data.name,
      type: "caregiver",
      scope: data.scope,
      legal_basis: "Agreed by the patient online",
      valid_from: today(),
      valid_to: data.validTo,
      status: "pending",
      granted_by_id: user.id,
      granted_by_name: account.display_name,
      granted_by_patient: true,
    });
    const code = await issueCode(db, { kind: "proxy", patient, proxyId: proxy.id, identityCheck: "Given by the patient", by: { user_id: user.id, name: account.display_name } });
    await auditPortal(portal, person, { action: "create", resourceType: "ProxyRelationship", resourceId: proxy.id, detail: `Offered ${data.scope} access to ${data.name} until ${data.validTo}` });
    return code;
  });

// The patient stops someone, or a proxy gives up their own access.
export const stopProxy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ proxyId: id }))
  .handler(async ({ data, context }) => {
    const portal = await loadPortal(context, { live: true });
    const { db, account, user } = portal;
    const proxy = await db.ProxyRelationship.get(data.proxyId).catch((error) => {
      if (error?.status === 404) return null;
      throw error;
    });
    const leaving = !!proxy && proxy.proxy_user_id === user.id;
    const owner = proxy && portal.people.find((p) => p.id === proxy.patient_id && p.relation === "self" && !p.unverified && !p.paused);
    if (!proxy || !["active", "pending"].includes(proxy.status) || (!leaving && !owner)) throw notFound("Record");
    if (!leaving) {
      if (proxy.type === "legal_authority") throw new AccessError("Only the hospital can change this. Please call or visit.", "REFUSED");
      requireFresh(portal);
    }
    const person = owner || (await requirePerson(portal, proxy.patient_id));
    await endProxy(db, proxy, { by: account.display_name, reason: leaving ? "Given up by the proxy" : "Stopped by the patient" });
    await auditPortal(portal, person, { action: "update", resourceType: "ProxyRelationship", resourceId: proxy.id, detail: `Proxy access ended: ${proxy.proxy_name}` });
    if (!leaving && proxy.proxy_user_id) {
      await notify(db, { userId: proxy.proxy_user_id, email: proxy.proxy_email, tenantId: proxy.tenant_id, kind: "proxy_ended", text: "Someone you helped has ended your access to their record." });
    }
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Security page
// ---------------------------------------------------------------------------

export const getPortalSecurity = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, user, session, account } = await loadPortal(context);
    const [sessions, events] = await Promise.all([
      db.PortalSession.filter({ user_id: user.id, status: "active", last_seen_at: { $gte: new Date(Date.now() - 15 * 60_000).toISOString() } }, { sort: "-last_seen_at", limit: 20 }),
      db.PortalAuthEvent.filter({ user_id: user.id }, { sort: "-at", limit: 20 }),
    ]);
    return {
      email: user.email,
      hasAccount: !!account,
      sessions: asList(sessions).map((s) => ({ id: s.id, device: s.user_agent, last_seen_at: s.last_seen_at, current: s.token_hash === session.token_hash })),
      events: asList(events).map((e) => ({ id: e.id, kind: e.kind, at: e.at, device: e.user_agent })),
    };
  });

export const endPortalSession = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sessionId: id.optional() }))
  .handler(async ({ data, context }) => {
    const { db, user, session } = await loadPortal(context);
    if (data.sessionId) {
      const target = asList(await db.PortalSession.filter({ id: data.sessionId, user_id: user.id }, { limit: 1 }))[0];
      if (!target) throw notFound("Session");
      await endSessions(db, { token_hash: target.token_hash }, "revoked");
      forget(`portal-session:${target.token_hash}`);
    } else {
      await endSessions(db, { token_hash: session.token_hash }, "ended");
      forget(`portal-session:${session.token_hash}`);
    }
    await authEvent(db, user.id, "session_ended");
    return { ok: true };
  });

export const closeMyAccount = defineAction({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const portal = await loadPortal(context, { live: true });
    requireFresh(portal);
    const { db, user, account, people } = portal;
    if (!account) throw notFound("Account");
    const own = people.filter((p) => p.relation === "self" && !p.unverified);
    const rows = asList(
      await db.ProxyRelationship.filter({ status: { $in: ["active", "pending"] }, $or: [{ proxy_user_id: user.id }, { patient_id: { $in: own.map((p) => p.id) }, granted_by_patient: true }] }, { limit: 100 }),
    );
    for (const proxy of rows) await endProxy(db, proxy, { by: account.display_name, reason: "Portal account closed" });
    // A suspended link stays as it is, so closing cannot be used to get round it.
    await db.PortalLink.updateMany({ user_id: user.id, status: { $in: ["active", "unverified"] } }, { $set: { status: "closed", status_reason: "Closed by the patient" } });
    await db.PortalAccount.update(account.id, { status: "closed", status_reason: "Closed by the patient", status_at: nowIso() });
    for (const person of own) await auditPortal(portal, person, { action: "close", resourceType: "PortalAccount", resourceId: account.id, detail: "Portal account closed by the patient" });
    await authEvent(db, user.id, "account_closed");
    await endSessions(db, { user_id: user.id }, "ended");
    forgetPortal(user.id);
    return { ok: true };
  });
