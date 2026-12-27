import "server-only";
// Helpers for staff lists built from what patients did in the portal.
import { asList } from "@/server/hospital/access";

// One person may hold several roles, so the main role is not enough to go by.
export const isDirector = (staff) => staff.__actor.roles.some((r) => r.key === "medical_director");
export const isDoctor = (staff) => isDirector(staff) || staff.__actor.roles.some((r) => r.key === "doctor");

// Patients on a list this person may see. Restricted records and other
// branches are left out and only counted.
export async function visiblePatients(db, staff, actor, ids) {
  const unique = [...new Set(ids)];
  const rows = unique.length ? asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: unique } }, { limit: 200 })) : [];
  return Object.fromEntries(rows.filter((p) => !p.restricted && (!actor.branchIds || !p.branch_id || actor.branchIds.includes(p.branch_id))).map((p) => [p.id, p]));
}
