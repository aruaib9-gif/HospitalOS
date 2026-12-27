import "server-only";
import { writeAudit } from "@/server/hospital/access";

// Opens a patient record with the facility's next MRN. Used by registration and
// by reception when it verifies someone who pre-registered online.
export async function createPatientRecord(db, { staff, tenant, actor }, data, purpose = "registration") {
  const seq = tenant.mrn_seq || 1;
  const mrn = `${tenant.mrn_prefix || "MRN"}/${new Date().getUTCFullYear()}/${String(seq).padStart(5, "0")}`;
  const branchId = staff.branch_id || (actor.branchIds ? actor.branchIds[0] : "");

  const patient = await db.Patient.create({
    ...data,
    tenant_id: staff.tenant_id,
    branch_id: branchId || "",
    mrn,
    status: "active",
    restricted: !!data.restricted,
  });

  await db.Tenant.update(tenant.id, { mrn_seq: seq + 1 });
  await writeAudit(db, staff, {
    action: "create",
    resourceType: "Patient",
    resourceId: patient.id,
    patientId: patient.id,
    patientMrn: mrn,
    detail: `Registered patient ${mrn}`,
    purpose,
  });
  return patient;
}
