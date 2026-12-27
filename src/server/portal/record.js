import "server-only";
// Shared by the results, medicines and documents pages: only full access gets
// in, and each page reads just enough to know what is private.
import { asList, notFound } from "@/server/hospital/access";
import { cached } from "@/server/hospital/cache";
import { hidesConfidential, sensitiveHidden } from "@/lib/portal/portalCore";
import { loadPortal, portalSetting, requirePerson, today } from "@/server/portal/portal";

export async function openFull(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified || person.scope !== "full") throw notFound("Record");
  return { portal, db: portal.db, person, own: { tenant_id: person.tenant_id, patient_id: person.id } };
}

export async function privateContext(portal, person) {
  const { db } = portal;
  const setting = await portalSetting(db, person.tenant_id);
  const own = { tenant_id: person.tenant_id, patient_id: person.id };
  const clinicIds = setting.confidential_clinic_ids;
  const needed = clinicIds.length > 0 || hidesConfidential(person.relation, person.birth_date, today(), setting);
  const [encounters, appointments, clinics] = needed
    ? await Promise.all([
        db.Encounter.filter(own, { sort: "-created_date", limit: 200 }),
        db.Appointment.filter(own, { sort: "-scheduled_at", limit: 200 }),
        clinicIds.length ? cached(`portal-clinics:${person.tenant_id}`, 60, () => db.Clinic.filter({ tenant_id: person.tenant_id, id: { $in: clinicIds } }, { limit: 100 })) : [],
      ])
    : [[], [], []];
  return {
    raw: { encounters: asList(encounters), appointments: asList(appointments) },
    view: { day: today(), setting, clinicNames: asList(clinics).map((c) => c.name), fresh: portal.fresh, hideSensitive: sensitiveHidden(portal.account, setting, Date.now()) },
  };
}

export const facility = (db, tenantId) =>
  cached(`portal-facility:${tenantId}`, 300, async () => {
    const t = await db.Tenant.get(tenantId);
    return { name: t.name, address: [t.address, t.state].filter(Boolean).join(", "), phone: t.phone || "" };
  });
