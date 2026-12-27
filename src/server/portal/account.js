import "server-only";
// Opens one person's bills for a portal call: checks the access, then reads
// just what the bills pages show.
import { asList, notFound } from "@/server/hospital/access";
import { loadLedger } from "@/server/hospital/account";
import { loadPortal, requirePerson } from "@/server/portal/portal";
import { privateContext } from "@/server/portal/record";

export async function openBills(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified || person.scope === "appointments") throw notFound("Record");
  return { portal, db: portal.db, person, own: { tenant_id: person.tenant_id, patient_id: person.id } };
}

export async function readAccount({ portal, db, person, own }) {
  const recent = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [record, ledger, refunds, attempts, packages, imaging] = await Promise.all([
    privateContext(portal, person),
    loadLedger(db, own.tenant_id, own.patient_id),
    db.Refund.filter(own, { sort: "-requested_at", limit: 20 }),
    db.GatewayPayment.filter({ ...own, status: { $in: ["pending", "processing"] }, returned_at: { $gte: recent } }, { sort: "-returned_at", limit: 20 }),
    db.PatientPackage.filter(own, { sort: "-created_date", limit: 20 }),
    db.ImagingOrder.filter({ ...own, preauth_status: { $in: ["pending", "approved", "declined"] }, status: { $in: ["requested", "awaiting_preauth", "awaiting_approval", "protocolled", "scheduled", "arrived"] } }, { sort: "-requested_at", limit: 20 }),
  ]);
  const plans = asList(packages);
  const instalments = plans.length ? asList(await db.PackageInstalment.filter({ ...own, package_id: { $in: plans.map((p) => p.id) } }, { sort: "due_date", limit: 400 })) : [];
  return {
    raw: { ...record.raw, ...ledger, refunds: asList(refunds), attempts: asList(attempts), packages: plans, instalments, imaging: asList(imaging) },
    view: { ...record.view, now: Date.now() },
  };
}
