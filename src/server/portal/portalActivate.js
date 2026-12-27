import "server-only";
// Turning a code from reception (or from the patient) into access, and online
// pre-registration. The most dangerous moment in the portal: every refusal says
// the same thing, and every attempt is recorded.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, requestMeta, writeAudit } from "@/server/hospital/access";
import { MAX_CODE_ATTEMPTS, MAX_FAILURES_PER_DAY, NOT_AVAILABLE, NO_MATCH, normalizeCode } from "@/lib/portal/portalCore";
import {
  accountOf,
  authEvent,
  changed,
  endSessions,
  forgetPortal,
  nameOf,
  notify,
  nowIso,
  portalSession,
  sha256,
  today,
} from "@/server/portal/portal";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function openAccount(db, user, name) {
  const account = await accountOf(db, user.id);
  if (account?.status === "deceased") refuse(NOT_AVAILABLE);
  if (!account) return db.PortalAccount.create({ user_id: user.id, email: user.email, display_name: name, status: "active" });
  if (account.status === "active") return account;
  return db.PortalAccount.update(account.id, { status: "active", status_reason: "", status_at: nowIso() });
}

const auditAs = (db, user, name, invite, patient, entry) =>
  writeAudit(db, { tenant_id: invite.tenant_id, user_id: user.id, full_name: name, user_email: user.email, staff_role: invite.kind === "patient" ? "patient" : "proxy" }, {
    resourceType: "PortalAccount",
    patientId: patient.id,
    patientMrn: patient.mrn || "",
    purpose: "patient portal activation",
    ...entry,
  });

// A patient who lost their old sign-in proves who they are at reception and gets
// a new code. The old account loses this hospital; the new one takes its place.
async function retireOldAccounts(db, invite, patient, account) {
  const old = asList(await db.PortalLink.filter({ patient_id: patient.id, status: "active" }, { limit: 20 })).filter((l) => l.user_id !== account.user_id);
  for (const link of old) {
    await db.PortalLink.update(link.id, { status: "closed", status_reason: "Moved to a new sign-in" });
    // The people this patient manages at this hospital come along, so the old
    // sign-in keeps no way in here.
    await db.ProxyRelationship.updateMany(
      { proxy_user_id: link.user_id, tenant_id: invite.tenant_id, status: "active" },
      { $set: { proxy_user_id: account.user_id, proxy_account_id: account.id, proxy_email: account.email } },
    );
    await endSessions(db, { user_id: link.user_id }, "revoked");
    forgetPortal(link.user_id);
    const previous = await db.PortalAccount.get(link.account_id);
    const text = "Your hospital record was moved to a new sign-in. If this was not you, call or visit the hospital now.";
    await notify(db, { userId: previous.user_id, email: previous.email, tenantId: invite.tenant_id, kind: "account_moved", text });
    await authEvent(db, link.user_id, "account_moved", "", { tenant_id: invite.tenant_id, patient_id: patient.id });
  }
  if (old.length) {
    await db.PortalAccount.update(account.id, { contact_changed_at: nowIso() });
    await notify(db, { userId: account.user_id, email: account.email, tenantId: invite.tenant_id, kind: "account_moved", text: "Your record now opens with this sign-in. Private results stay hidden for a short time to keep you safe." });
  }
}

export const redeemCode = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ code: z.string().max(40), birthDate: day }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { user } = context;
    await portalSession(db, user);

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [byUser, byIp] = await Promise.all([
      db.PortalAuthEvent.count({ user_id: user.id, kind: "code_failed", at: { $gte: since } }),
      db.PortalAuthEvent.count({ ip_address: requestMeta().ip, kind: "code_failed", at: { $gte: since } }),
    ]);
    // Many patients can share the hospital's own connection, so its limit is higher.
    if (byUser >= MAX_FAILURES_PER_DAY || byIp >= MAX_FAILURES_PER_DAY * 5) refuse("Too many tries today. Please ask at reception.");

    const code = normalizeCode(data.code);
    const invite = code && asList(await db.ActivationInvite.filter({ code_hash: await sha256(code), status: "open" }, { limit: 1 }))[0];
    const patient = invite && (await db.Patient.get(invite.patient_id));
    const good = invite && invite.expires_at > nowIso() && patient.birth_date?.slice(0, 10) === data.birthDate && patient.status !== "deceased";
    if (!good) {
      if (invite) {
        const attempts = (invite.attempts || 0) + 1;
        await db.ActivationInvite.updateMany({ id: invite.id, status: "open" }, { $set: { attempts, status: attempts >= MAX_CODE_ATTEMPTS ? "locked" : "open" } });
        await auditAs(db, user, user.email, invite, patient, { action: "access_denied", outcome: "denied", resourceId: invite.id, detail: "Portal activation code refused" });
      }
      await authEvent(db, user.id, "code_failed", "", invite ? { tenant_id: invite.tenant_id, patient_id: invite.patient_id } : {});
      refuse(NO_MATCH);
    }

    const mine = asList(await db.PortalLink.filter({ user_id: user.id, status: { $in: ["active", "suspended"] } }, { limit: 50 }));
    const proxy = invite.kind === "proxy" ? await db.ProxyRelationship.get(invite.proxy_id) : null;
    if (proxy) {
      if (proxy.status !== "pending") refuse(NO_MATCH);
      if (mine.some((l) => l.patient_id === patient.id)) refuse("This code is for someone who helps you. Give it to them. They use their own account.");
      if (mine.some((l) => l.tenant_id === invite.tenant_id && l.status === "suspended")) refuse(NOT_AVAILABLE);
    } else {
      // An account is one person. A shared phone still means one account each.
      const others = await Promise.all(mine.filter((l) => l.patient_id !== patient.id).map((l) => db.Patient.get(l.patient_id)));
      if (others.some((p) => p.birth_date?.slice(0, 10) !== data.birthDate)) {
        refuse("This account belongs to someone else. Sign out, then sign in with the patient's own account.");
      }
      const suspended = await db.PortalLink.count({ patient_id: patient.id, status: "suspended" });
      if (suspended) refuse(NOT_AVAILABLE);
    }

    const account = await openAccount(db, user, proxy ? user.full_name || proxy.proxy_name : nameOf(patient));

    // The first request to get here wins; a second one finds the code used.
    const claimed = await db.ActivationInvite.updateMany({ id: invite.id, status: "open" }, { $set: { status: "used", used_by_user_id: user.id, used_at: nowIso() } });
    if (!changed(claimed)) refuse(NO_MATCH);

    if (proxy) {
      await db.ProxyRelationship.update(proxy.id, { status: "active", proxy_user_id: user.id, proxy_account_id: account.id, proxy_email: user.email });
      await authEvent(db, user.id, "proxy_added", "", { tenant_id: invite.tenant_id, patient_id: patient.id });
      const own = asList(await db.PortalLink.filter({ patient_id: patient.id, status: "active" }, { limit: 5 }));
      for (const link of own) {
        const holder = await db.PortalAccount.get(link.account_id);
        await notify(db, { userId: holder.user_id, email: holder.email, tenantId: invite.tenant_id, kind: "proxy_added", text: `${proxy.proxy_name} can now see part of your record. You can check or stop this under People.` });
      }
    } else {
      await retireOldAccounts(db, invite, patient, account);
      if (!mine.some((l) => l.patient_id === patient.id)) {
        await db.PortalLink.create({
          account_id: account.id,
          user_id: user.id,
          tenant_id: invite.tenant_id,
          branch_id: invite.branch_id,
          patient_id: patient.id,
          status: "active",
          method: "assisted",
          identity_check: invite.identity_check,
          verified_by_id: invite.created_by_user_id,
          verified_by_name: invite.created_by_name,
          verified_at: nowIso(),
        });
      }
      await authEvent(db, user.id, "activated", "", { tenant_id: invite.tenant_id, patient_id: patient.id });
    }
    await auditAs(db, user, account.display_name, invite, patient, {
      action: "approve",
      resourceId: account.id,
      detail: proxy ? `Proxy access started: ${proxy.proxy_name} for ${patient.mrn}` : `Portal activated. Identity checked by ${invite.created_by_name}`,
    });
    forgetPortal(user.id);
    return { patientId: patient.id };
  });

// ---------------------------------------------------------------------------
// Pre-registration: details for reception to check. No record is opened.
// ---------------------------------------------------------------------------

export const listOpenFacilities = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const settings = asList(await db.PortalSetting.filter({ preregistration: true }, { limit: 50 }));
    if (!settings.length) return { facilities: [] };
    const tenants = asList(await db.Tenant.filter({ id: { $in: settings.map((s) => s.tenant_id) }, status: "active" }, { sort: "name", limit: 50 }));
    return { facilities: tenants.map((t) => ({ id: t.id, name: t.name, state: t.state || "" })) };
  });

export const preRegister = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      facilityId: z.string().min(1).max(60),
      given_name: z.string().trim().min(1).max(80),
      family_name: z.string().trim().min(1).max(80),
      sex: z.enum(["female", "male", "other", "unknown"]),
      birth_date: day,
      phone: z.string().trim().min(7).max(20),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { user } = context;
    await portalSession(db, user);
    const { facilityId, ...details } = data;
    if (details.birth_date > today()) refuse("Check the date of birth.");
    const open = await db.PortalSetting.count({ tenant_id: facilityId, preregistration: true });
    if (!open) refuse("This hospital does not take new patients online. Please visit reception.");
    const existing = await db.PortalLink.count({ user_id: user.id, tenant_id: facilityId, status: { $in: ["active", "unverified", "suspended"] } });
    if (existing) refuse("You are already registered at this hospital.");

    const account = await openAccount(db, user, nameOf(details));
    const link = await db.PortalLink.create({ account_id: account.id, user_id: user.id, tenant_id: facilityId, patient_id: "", status: "unverified", method: "preregistration", details });
    await authEvent(db, user.id, "preregistered", "", { tenant_id: facilityId });
    await writeAudit(db, { tenant_id: facilityId, user_id: user.id, full_name: nameOf(details), user_email: user.email, staff_role: "patient" }, {
      action: "create",
      resourceType: "PortalLink",
      resourceId: link.id,
      purpose: "patient portal",
      detail: "Pre-registered online. Not verified.",
    });
    forgetPortal(user.id);
    return { ok: true };
  });
