import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  asList,
  authorize,
  invokeBreakGlass,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";

const registerSchema = z.object({
  given_name: z.string().min(1).max(80),
  family_name: z.string().min(1).max(80),
  other_names: z.string().max(80).optional(),
  sex: z.enum(["female", "male", "other", "unknown"]),
  birth_date: z.string().max(20).optional(),
  phone: z.string().max(30).optional(),
  alt_phone: z.string().max(30).optional(),
  address_line: z.string().max(160).optional(),
  city: z.string().max(60).optional(),
  state: z.string().max(60).optional(),
  blood_group: z.string().max(8).optional(),
  allergies: z.array(z.string().max(60)).max(20).optional(),
  next_of_kin_name: z.string().max(80).optional(),
  next_of_kin_phone: z.string().max(30).optional(),
  next_of_kin_relationship: z.string().max(40).optional(),
  payer_type: z.enum(["self_pay", "hmo", "corporate", "nhia"]).optional(),
  hmo_name: z.string().max(80).optional(),
  hmo_member_number: z.string().max(60).optional(),
  restricted: z.boolean().optional(),
  restriction_reason: z.string().max(200).optional(),
});

export const listPatients = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ query: z.string().max(80).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "patient.read" });

    const q = (data?.query || "").trim();
    const filter = { tenant_id: staff.tenant_id };
    // Branch scope: a user assigned only to one branch sees that branch's records.
    if (actor.branchIds) filter.branch_id = { $in: actor.branchIds };
    if (q) {
      filter.$or = [
        { mrn: { $regex: q, $options: "i" } },
        { given_name: { $regex: q, $options: "i" } },
        { family_name: { $regex: q, $options: "i" } },
        { phone: { $regex: q, $options: "i" } },
      ];
    }

    const items = asList(
      await db.Patient.filter(filter, { sort: "-created_date", limit: 40 }),
    );
    return { items };
  });

// Demographics-only search for the billing desk and pickers: returns no clinical
// content, so a finance role can find the right patient without a chart grant.
export const searchPatientDemographics = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ query: z.string().max(80).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, {
      action: "patient.read_demographics",
    });

    const q = (data?.query || "").trim();
    const filter = { tenant_id: staff.tenant_id };
    if (actor.branchIds) filter.branch_id = { $in: actor.branchIds };
    if (q) {
      filter.$or = [
        { mrn: { $regex: q, $options: "i" } },
        { given_name: { $regex: q, $options: "i" } },
        { family_name: { $regex: q, $options: "i" } },
        { phone: { $regex: q, $options: "i" } },
      ];
    }

    const rows = asList(
      await db.Patient.filter(filter, { sort: "-created_date", limit: 12 }),
    );
    return {
      items: rows.map((p) => ({
        id: p.id,
        mrn: p.mrn,
        given_name: p.given_name,
        family_name: p.family_name,
        sex: p.sex,
        birth_date: p.birth_date,
        phone: p.phone,
        payer_type: p.payer_type,
        restricted: !!p.restricted,
      })),
    };
  });

export const createPatient = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(registerSchema)
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant, actor } = await authorize(db, context.user, { action: "patient.register" });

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
      purpose: "registration",
    });

    return patient;
  });

export const getPatient = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1), purpose: z.string().max(120).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "patient.read" });

    let patient;
    let access;
    try {
      ({ patient, access } = await loadPatient(db, staff, data.patientId));
    } catch (error) {
      if (error.code === "RESTRICTED_RECORD") return { restrictedBlocked: true };
      throw error;
    }

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "Patient",
      resourceId: patient.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: data.purpose || "clinical care",
      breakGlass: access.breakGlass,
      detail: access.breakGlass ? `Break-glass: ${access.grant.reason}` : "",
    });

    const scope = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const [encounters, notes, diagnoses, labOrders, drugOrders] = await Promise.all([
      db.Encounter.filter(scope, { sort: "-created_date", limit: 40 }),
      db.ClinicalNote.filter(scope, { sort: "-created_date", limit: 40 }),
      db.Diagnosis.filter(scope, { sort: "-created_date", limit: 60 }),
      db.LabOrder.filter(scope, { sort: "-created_date", limit: 60 }),
      db.DrugOrder.filter(scope, { sort: "-created_date", limit: 60 }),
    ]);

    return {
      restrictedBlocked: false,
      breakGlass: access.breakGlass,
      patient,
      encounters: asList(encounters),
      notes: asList(notes),
      diagnoses: asList(diagnoses),
      labOrders: asList(labOrders),
      drugOrders: asList(drugOrders),
    };
  });

export const grantBreakGlass = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      reason: z.string().min(10).max(300),
      purpose: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "breakglass.invoke" });

    const event = await invokeBreakGlass(db, staff, {
      patientId: data.patientId,
      reason: data.reason,
      purpose: data.purpose || "emergency care",
    });

    return { granted: true, expires_at: event.expires_at, eventId: event.id };
  });