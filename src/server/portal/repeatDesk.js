import "server-only";
// Staff side of repeat prescriptions: the prescriber decides, the pharmacy says
// when it is ready. Approving runs the same safety checks as prescribing.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadPatient, notFound, writeAudit } from "@/server/hospital/access";
import { flowChanged } from "@/server/hospital/flow";
import { INTERACTION_SOURCE, plainInstructions } from "@/lib/hospital/formulary";
import { evaluatePrescription, licenceState, raiseCharge } from "@/server/hospital/pharmacy";
import { assertLicensed } from "@/server/hospital/workforce";
import { isDirector, visiblePatients } from "@/server/portal/desk";
import { changed, nameOf, nowIso } from "@/server/portal/portal";
import { repeatMoved, tellMedicine } from "@/server/portal/repeat";

const id = z.string().min(1).max(60);
const COPIED = ["branch_id", "patient_id", "encounter_id", "medication_code", "product_id", "product_name", "brand_name", "drug_name", "generic_name", "atc_code", "nafdac_number", "strength", "form", "dose", "dose_value", "dose_unit", "doses_per_day", "route", "frequency", "duration_days", "quantity", "indication", "instructions", "repeatable"];

export const listRepeatRequests = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "rx.prescribe" });
    const mine = isDirector(staff) ? {} : { prescriber_id: staff.user_id };
    const rows = asList(await db.RepeatRequest.filter({ tenant_id: staff.tenant_id, status: "requested", ...mine }, { sort: "requested_at", limit: 100 }));
    const [patients, orders] = await Promise.all([
      visiblePatients(db, staff, actor, rows.map((r) => r.patient_id)),
      rows.length ? db.DrugOrder.filter({ tenant_id: staff.tenant_id, id: { $in: rows.map((r) => r.order_id) } }, { limit: 100 }) : [],
    ]);
    const original = new Map(asList(orders).map((o) => [o.id, o]));
    const open = rows.filter((r) => patients[r.patient_id] && original.has(r.order_id));
    await writeAudit(db, staff, { action: "read", resourceType: "RepeatRequest", purpose: "patient portal", detail: `Opened repeat requests (${open.length})` });
    return {
      hidden: rows.length - open.length,
      items: open.map((r) => {
        const order = original.get(r.order_id);
        return { id: r.id, drug: r.drug_name, how: plainInstructions(order), quantity: order.quantity, last: order.dispensed_at || order.signed_at, note: r.note, at: r.requested_at, by: r.requested_by_name, prescriber: r.prescriber_name, patient_id: r.patient_id, patient: nameOf(patients[r.patient_id]), mrn: patients[r.patient_id].mrn };
      }),
    };
  });

export const decideRepeat = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id, approve: z.boolean(), reason: z.string().trim().max(300), override: z.string().trim().max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prescribe" });
    const row = await db.RepeatRequest.get(data.id).catch((error) => {
      if (error?.status === 404) return null;
      throw error;
    });
    if (!row || row.tenant_id !== staff.tenant_id) throw notFound("Request");
    if (row.prescriber_id !== staff.user_id && !isDirector(staff)) throw new AccessError("This request went to another prescriber.", "ROLE_DENIED");
    const { patient } = await loadPatient(db, staff, row.patient_id);
    const claim = async (fields) => {
      if (!changed(await db.RepeatRequest.updateMany({ id: row.id, status: "requested" }, { $set: { decided_by_name: staff.full_name, decided_at: nowIso(), ...fields } }))) throw new AccessError("Someone has already dealt with this.", "REFUSED", 409);
    };
    const audit = (action, detail) => writeAudit(db, staff, { action, resourceType: "RepeatRequest", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "prescribing", detail });

    if (!data.approve) {
      if (data.reason.length < 5) throw new AccessError("Tell the patient why, and what to do next.", "REFUSED", 400);
      await claim({ status: "declined", reason: data.reason });
      await audit("reject", `Repeat of ${row.drug_name} declined: ${data.reason}`);
      await tellMedicine(db, row);
      return { ok: true };
    }

    await assertLicensed(db, staff, "signing a prescription");
    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");
    const order = await db.DrugOrder.get(row.order_id);
    const medication = asList(await db.Medication.filter({ tenant_id: staff.tenant_id, code: order.medication_code, is_active: true }, { limit: 1 }))[0];
    if (!medication || medication.is_controlled || order.is_controlled || order.status === "stopped") throw new AccessError("This medicine cannot be repeated without seeing the patient.", "REFUSED", 400);
    // No visit is passed in: a weight taken months ago must not size a child's dose.
    const checks = await evaluatePrescription(db, staff, { medication, patient, encounter: null, doseValue: Number(order.dose_value) || 0, doseUnit: order.dose_unit || "mg", frequency: order.frequency });
    const stops = checks.alerts.filter((a) => a.tier === "hard_stop");
    if (stops.length) throw new AccessError(stops.map((a) => `${a.title}: ${a.detail}`).join(" "), "HARD_STOP", 422);
    const warnings = checks.alerts.filter((a) => a.tier === "interruptive");
    if (warnings.length && data.override.length < 5) return { ok: false, warnings: warnings.map((a) => `${a.title}: ${a.detail}`) };

    await claim({ status: "approved", reason: data.reason });
    try {
      const at = nowIso();
      const next = await db.DrugOrder.create({
        ...Object.fromEntries(COPIED.filter((key) => order[key] !== undefined && order[key] !== null).map((key) => [key, order[key]])),
        tenant_id: staff.tenant_id,
        order_number: `RX-${Date.now().toString(36).toUpperCase()}`,
        repeat_of: order.id,
        quantity_dispensed: 0,
        quantity_owed: order.quantity,
        alerts: checks.alerts,
        overrides: warnings.length ? [{ code: warnings.map((a) => a.code).join(","), reason: data.override, by: staff.full_name, by_id: staff.user_id, at }] : [],
        status: "active",
        review_status: "pending",
        prescribed_by_id: staff.user_id,
        prescribed_by_name: staff.full_name,
        prescribed_by_role: staff.staff_role,
        prescribed_at: at,
        signed_by_id: staff.user_id,
        signed_by_name: staff.full_name,
        signed_at: at,
        interaction_source: INTERACTION_SOURCE,
        price_kobo: order.price_kobo || medication.price_kobo || 0,
      });
      await db.RepeatRequest.update(row.id, { new_order_id: next.id });
      const charge = await raiseCharge(db, staff, next, next.price_kobo);
      if (charge.invoice) await db.DrugOrder.update(next.id, { invoice_id: charge.invoice.id, line_total_kobo: charge.lineTotal });
      await audit("sign", `Repeat of ${row.drug_name} approved as ${next.order_number}${warnings.length ? `. Override: ${data.override}` : ""}`);
    } catch (error) {
      // Nothing was prescribed, so the request goes back on the list.
      await db.RepeatRequest.updateMany({ id: row.id, status: "approved", new_order_id: "" }, { $set: { status: "requested", decided_by_name: "", decided_at: "" } });
      throw error;
    }
    await flowChanged(db, staff.tenant_id, patient.id);
    await tellMedicine(db, row);
    return { ok: true };
  });

export const markRepeatReady = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prepare" });
    const order = await db.DrugOrder.get(data.orderId);
    if (order.tenant_id !== staff.tenant_id) throw notFound("Prescription");
    await loadPatient(db, staff, order.patient_id);
    if (!(await repeatMoved(db, order, "ready"))) throw new AccessError("The patient has already been told.", "BAD_STATE", 409);
    await writeAudit(db, staff, { action: "update", resourceType: "DrugOrder", resourceId: order.id, patientId: order.patient_id, purpose: "dispensing", detail: `${order.drug_name}: patient told it is ready to collect` });
    return { ok: true };
  });
