import "server-only";
import { asList, writeAudit } from "@/server/hospital/access";
import { raiseDueInstalments } from "@/server/hospital/packageRules";
import { sendToPatient } from "@/server/portal/message";
import { ageOn } from "@/lib/portal/portalCore";
import { runReleaseChase } from "@/server/portal/releaseChase";
import { remindOwners } from "@/server/portal/serviceTick";
import { endForDeath, endProxy, notify, nowIso, portalSetting, today } from "@/server/portal/portal";

const SYSTEM = "Patient portal";
const PAGE = 200;

async function allActive(db, query) {
  const rows = [];
  let cursor;
  do {
    const page = await db.ProxyRelationship.page({ status: "active", ...query }, { sort: "created_date", limit: PAGE, ...(cursor ? { cursor } : {}) });
    rows.push(...page.items);
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor);
  return rows;
}

const audit = (db, proxy, detail) =>
  writeAudit(db, { tenant_id: proxy.tenant_id, full_name: SYSTEM, staff_role: "system" }, { action: "update", resourceType: "ProxyRelationship", resourceId: proxy.id, patientId: proxy.patient_id, purpose: "patient portal", detail });

async function tellPatient(db, proxy, kind, text) {
  for (const link of asList(await db.PortalLink.filter({ patient_id: proxy.patient_id, status: "active" }, { limit: 5 }))) {
    const account = await db.PortalAccount.get(link.account_id);
    await notify(db, { userId: account.user_id, email: account.email, tenantId: proxy.tenant_id, kind, text });
  }
}

const tellProxy = (db, proxy, kind, text) => notify(db, { userId: proxy.proxy_user_id, email: proxy.proxy_email, tenantId: proxy.tenant_id, kind, text });

export async function runPortalDaily(db) {
  const day = today();
  const done = { reduced: 0, ended: 0, deceased: 0 };

  for (const proxy of await allActive(db, { valid_to: { $lt: day } })) {
    await endProxy(db, proxy, { by: SYSTEM, reason: "End date reached" });
    await audit(db, proxy, `Proxy access ended on its end date: ${proxy.proxy_name}`);
    await tellProxy(db, proxy, "proxy_ended", "Your access to someone's record has reached its end date. Ask at reception if you still need it.");
    done.ended += 1;
  }

  for (const proxy of await allActive(db, { type: "parent", scope: "full", reduced_at: "", youth_consent_at: "" })) {
    const patient = await db.Patient.get(proxy.patient_id);
    const age = ageOn(patient.birth_date, day);
    if (age !== null && age < (await portalSetting(db, proxy.tenant_id)).reduce_age) continue;
    await db.ProxyRelationship.update(proxy.id, { reduced_at: nowIso() });
    await audit(db, proxy, `Parent access reduced to appointments and bills by age: ${proxy.proxy_name}`);
    await tellProxy(db, proxy, "proxy_reduced", "A young person you help is now old enough to manage their own record. You can still see their appointments and bills.");
    await tellPatient(db, proxy, "proxy_reduced", `You are now old enough to manage your own record. ${proxy.proxy_name} can only see your appointments and bills. To change this, ask at reception.`);
    done.reduced += 1;
  }

  // Deaths recorded anywhere else in the system.
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  for (const patient of asList(await db.Patient.filter({ status: "deceased", updated_date: { $gte: since } }, { limit: PAGE }))) {
    await endForDeath(db, patient, SYSTEM);
    done.deceased += 1;
  }

  await db.ActivationInvite.updateMany({ status: "open", expires_at: { $lt: nowIso() } }, { $set: { status: "expired" } });
  const due = await raiseDueInstalments(db);
  for (const row of due) await sendToPatient(db, row, { category: "service", kind: "instalment_due", text: "A package payment is due today. Open Bills to see it." });
  done.instalments = due.length;
  done.results = await runReleaseChase(db);
  done.deadlines = await remindOwners(db);
  return done;
}
