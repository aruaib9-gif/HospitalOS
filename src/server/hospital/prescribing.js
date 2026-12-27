import "server-only";
// Prescribing: the formulary, the safety checks and the signed prescription.
//
// Every check runs server-side: an allergy hard stop cannot be overridden by any
// role, and an interruptive alert needs a stored reason. The prescription carries
// the charge, priced from the catalogue, never from the browser.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { assertLicensed } from "@/server/hospital/workforce";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  loadEncounter,
  writeAudit,
} from "@/server/hospital/access";
import {
  OPEN_STATUSES,
  ensurePharmacySeed,
  evaluatePrescription,
  licenceState,
  raiseCharge,
} from "@/server/hospital/pharmacy";
import { flowChanged } from "@/server/hospital/flow";
import { INTERACTION_SOURCE, ORDER_SETS } from "@/lib/hospital/formulary";
import { repeatMoved } from "@/server/portal/repeat";

export const getFormulary = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "pharmacy" });
    await ensurePharmacySeed(db, staff);

    const [medications, products, recent] = await Promise.all([
      db.Medication.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "generic_name", limit: 300 },
      ),
      db.Product.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "brand_name", limit: 400 },
      ),
      db.DrugOrder.filter(
        { tenant_id: staff.tenant_id, prescribed_by_id: staff.user_id },
        { sort: "-prescribed_at", limit: 20 },
      ),
    ]);

    const favouriteCodes = [...new Set(asList(recent).map((o) => o.medication_code).filter(Boolean))];

    return {
      medications: asList(medications),
      products: asList(products),
      favourites: favouriteCodes,
      orderSets: ORDER_SETS,
      interactionSource: INTERACTION_SOURCE,
    };
  });

const prescribeSchema = z.object({
  encounterId: z.string().min(1),
  medicationCode: z.string().min(1).max(80),
  productId: z.string().optional(),
  doseValue: z.number().min(0).max(100000),
  doseUnit: z.enum(["mg", "mcg", "ml", "tablet", "capsule", "sachet", "puff"]),
  route: z.string().min(1).max(20),
  frequency: z.string().min(1).max(20),
  durationDays: z.number().min(1).max(180),
  quantity: z.number().min(1).max(2000),
  indication: z.string().max(160).optional(),
  instructions: z.string().max(300).optional(),
  overrideReason: z.string().max(300).optional(),
  repeatable: z.boolean().optional(),
  sign: z.boolean().optional(),
});

export const prescribeDrug = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(prescribeSchema)
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prescribe" });
    if (data.sign) await assertLicensed(db, staff, "signing a prescription");

    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");

    await ensurePharmacySeed(db, staff);

    const medication = (
      asList(
        await db.Medication.filter(
          { tenant_id: staff.tenant_id, code: data.medicationCode },
          { limit: 1 },
        ),
      )
    )[0];
    if (!medication) {
      throw new AccessError("That medicine is not on the facility formulary.", "BAD_DRUG", 400);
    }

    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);
    if (encounter.signed_at) {
      throw new AccessError("This encounter is signed; new prescriptions are blocked.", "SIGNED_IMMUTABLE");
    }

    const evaluation = await evaluatePrescription(db, staff, {
      medication,
      patient,
      encounter,
      doseValue: data.doseValue,
      doseUnit: data.doseUnit,
      frequency: data.frequency,
    });

    const hardStops = evaluation.alerts.filter((a) => a.tier === "hard_stop");
    if (hardStops.length) {
      throw new AccessError(
        hardStops.map((a) => `${a.title}: ${a.detail}`).join(" "),
        "HARD_STOP",
        422,
      );
    }

    const interruptive = evaluation.alerts.filter((a) => a.tier === "interruptive");
    if (interruptive.length && !(data.overrideReason || "").trim()) {
      return {
        requiresOverride: true,
        alerts: evaluation.alerts,
        suggestedMg: evaluation.suggestedMg,
        weightKg: evaluation.weightKg,
      };
    }

    const product = data.productId
      ? asList(
          await db.Product.filter(
            { tenant_id: staff.tenant_id, id: data.productId },
            { limit: 1 },
          ),
        )[0]
      : null;

    const sign = data.sign !== false;
    const now = new Date().toISOString();
    const unitPrice = Number(product?.price_kobo || medication.price_kobo) || 0;

    const order = await db.DrugOrder.create({
      tenant_id: staff.tenant_id,
      branch_id: encounter.branch_id || staff.branch_id || "",
      patient_id: patient.id,
      encounter_id: encounter.id,
      order_number: `RX-${Date.now().toString(36).toUpperCase()}`,
      medication_code: medication.code,
      product_id: product?.id || "",
      product_name: product?.brand_name || "",
      brand_name: product?.brand_name || "",
      drug_name: `${medication.generic_name} ${medication.strength}`,
      generic_name: medication.generic_name,
      atc_code: medication.atc_code,
      nafdac_number: product?.nafdac_number || "",
      strength: medication.strength,
      form: medication.form,
      dose: `${data.doseValue} ${data.doseUnit}`,
      dose_value: data.doseValue,
      dose_unit: data.doseUnit,
      doses_per_day: evaluation.perDay,
      route: data.route,
      frequency: data.frequency,
      duration_days: data.durationDays,
      quantity: data.quantity,
      quantity_dispensed: 0,
      quantity_owed: data.quantity,
      indication: data.indication || "",
      instructions: data.instructions || "",
      is_controlled: !!medication.is_controlled,
      repeatable: !!data.repeatable && !medication.is_controlled,
      weight_kg: evaluation.weightKg || undefined,
      mg_per_kg: evaluation.mgPerKg || undefined,
      daily_mg: evaluation.dailyMg || undefined,
      max_daily_mg: evaluation.maxDailyMg || undefined,
      alerts: evaluation.alerts,
      overrides: interruptive.length
        ? [
            {
              code: interruptive.map((a) => a.code).join(","),
              reason: data.overrideReason.trim(),
              by: staff.full_name,
              by_id: staff.user_id,
              at: now,
            },
          ]
        : [],
      status: sign ? "active" : "draft",
      review_status: "pending",
      prescribed_by_id: staff.user_id,
      prescribed_by_name: staff.full_name,
      prescribed_by_role: staff.staff_role,
      prescribed_at: now,
      signed_by_id: sign ? staff.user_id : "",
      signed_by_name: sign ? staff.full_name : "",
      signed_at: sign ? now : "",
      interaction_source: INTERACTION_SOURCE,
      price_kobo: unitPrice,
    });

    let invoice = null;
    if (sign) {
      const charge = await raiseCharge(db, staff, order, unitPrice);
      invoice = charge.invoice;
      if (invoice) {
        await db.DrugOrder.update(order.id, {
          invoice_id: invoice.id,
          line_total_kobo: charge.lineTotal,
        });
      }
    }

    await writeAudit(db, staff, {
      action: sign ? "sign" : "create",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "prescribing",
      detail: `${order.drug_name} ${data.doseValue} ${data.doseUnit} ${data.route} ${data.frequency} for ${data.durationDays} days${
        interruptive.length ? ` · override: ${data.overrideReason.trim()}` : ""
      }${sign ? "" : " (draft)"}`,
    });

    await flowChanged(db, staff.tenant_id, patient.id);
    return {
      requiresOverride: false,
      alerts: evaluation.alerts,
      suggestedMg: evaluation.suggestedMg,
      weightKg: evaluation.weightKg,
      order: { ...order, invoice_id: invoice?.id || "" },
    };
  });

export const signPrescription = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      overrideReason: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prescribe" });
    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_EXPIRED");

    const order = await db.DrugOrder.get(data.orderId).catch(() => null);
    if (!order) throw new AccessError("Prescription not found.", "NOT_FOUND", 404);
    if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "DrugOrder", order.id);
    if (order.status !== "draft") {
      throw new AccessError("Only a draft prescription can be signed.", "BAD_STATE", 400);
    }

    const medication = (
      asList(
        await db.Medication.filter(
          { tenant_id: staff.tenant_id, code: order.medication_code },
          { limit: 1 },
        ),
      )
    )[0];
    if (!medication) {
      throw new AccessError("This medicine is no longer on the formulary.", "BAD_DRUG", 400);
    }

    const { encounter, patient } = await loadEncounter(db, staff, order.encounter_id);
    if (encounter.signed_at) {
      throw new AccessError("This encounter is signed; new prescriptions are blocked.", "SIGNED_IMMUTABLE");
    }

    const evaluation = await evaluatePrescription(db, staff, {
      medication,
      patient,
      encounter,
      doseValue: Number(order.dose_value) || 0,
      doseUnit: order.dose_unit || "mg",
      frequency: order.frequency,
    });

    const hardStops = evaluation.alerts.filter((a) => a.tier === "hard_stop");
    if (hardStops.length) {
      throw new AccessError(
        hardStops.map((a) => `${a.title}: ${a.detail}`).join(" "),
        "HARD_STOP",
        422,
      );
    }
    const interruptive = evaluation.alerts.filter((a) => a.tier === "interruptive");
    if (interruptive.length && !(data.overrideReason || "").trim()) {
      return { requiresOverride: true, alerts: evaluation.alerts };
    }

    const now = new Date().toISOString();
    const charge = await raiseCharge(db, staff, order, Number(order.price_kobo) || 0);

    const updated = await db.DrugOrder.update(order.id, {
      status: "active",
      signed_by_id: staff.user_id,
      signed_by_name: staff.full_name,
      signed_at: now,
      alerts: evaluation.alerts,
      overrides: interruptive.length
        ? [
            ...(order.overrides || []),
            {
              code: interruptive.map((a) => a.code).join(","),
              reason: data.overrideReason.trim(),
              by: staff.full_name,
              by_id: staff.user_id,
              at: now,
            },
          ]
        : order.overrides || [],
      invoice_id: charge.invoice?.id || order.invoice_id || "",
      line_total_kobo: charge.lineTotal,
      daily_mg: evaluation.dailyMg || undefined,
      max_daily_mg: evaluation.maxDailyMg || undefined,
      mg_per_kg: evaluation.mgPerKg || undefined,
      weight_kg: evaluation.weightKg || undefined,
    });

    await writeAudit(db, staff, {
      action: "sign",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "prescribing",
      detail: `${order.drug_name} signed${interruptive.length ? ` · override: ${data.overrideReason.trim()}` : ""}`,
    });

    await flowChanged(db, staff.tenant_id, patient.id);
    return { requiresOverride: false, order: updated };
  });

export const stopPrescription = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), reason: z.string().min(5).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prescribe" });

    const order = await db.DrugOrder.get(data.orderId).catch(() => null);
    if (!order) throw new AccessError("Prescription not found.", "NOT_FOUND", 404);
    if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "DrugOrder", order.id);
    if (!OPEN_STATUSES.includes(order.status)) {
      throw new AccessError("Only an active prescription can be stopped.", "BAD_STATE", 400);
    }

    const updated = await db.DrugOrder.update(order.id, {
      status: "stopped",
      stopped_reason: data.reason,
      stopped_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "prescribing",
      detail: `${order.drug_name} stopped. Reason: ${data.reason}`,
    });
    await repeatMoved(db, order, "declined");

    await flowChanged(db, staff.tenant_id, order.patient_id);
    return updated;
  });

export const cancelPrescription = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), reason: z.string().min(5).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.prescribe" });

    const order = await db.DrugOrder.get(data.orderId).catch(() => null);
    if (!order) throw new AccessError("Prescription not found.", "NOT_FOUND", 404);
    if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "DrugOrder", order.id);
    if (!["draft", "active"].includes(order.status) || Number(order.quantity_dispensed) > 0) {
      throw new AccessError(
        "Only a prescription with nothing dispensed can be cancelled; stop it instead.",
        "BAD_STATE",
        400,
      );
    }

    const updated = await db.DrugOrder.update(order.id, {
      status: "cancelled",
      cancelled_reason: data.reason,
      cancelled_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "prescribing",
      detail: `${order.drug_name} cancelled. Reason: ${data.reason}`,
    });
    await repeatMoved(db, order, "declined");

    await flowChanged(db, staff.tenant_id, order.patient_id);
    return updated;
  });

export const reviewPrescription = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      action: z.enum(["accept", "query", "reject"]),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.review" });

    const order = await db.DrugOrder.get(data.orderId).catch(() => null);
    if (!order) throw new AccessError("Prescription not found.", "NOT_FOUND", 404);
    if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "DrugOrder", order.id);

    if (data.action === "reject" && (data.note || "").trim().length < 5) {
      throw new AccessError("Give a reason when rejecting a prescription.", "BAD_REQUEST", 400);
    }

    const now = new Date().toISOString();
    const patch = {
      review_status:
        data.action === "accept" ? "accepted" : data.action === "query" ? "queried" : "rejected",
      review_note: data.note || "",
      reviewed_by_id: staff.user_id,
      reviewed_by_name: staff.full_name,
      reviewed_at: now,
    };
    if (data.action === "reject") {
      patch.status = "rejected";
      patch.cancelled_reason = data.note;
      patch.cancelled_at = now;
    }

    const updated = await db.DrugOrder.update(order.id, patch);

    await writeAudit(db, staff, {
      action: "verify",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "pharmacy review",
      detail: `${order.drug_name}: ${data.action}${data.note ? ` — ${data.note}` : ""}`,
    });
    if (data.action === "reject") await repeatMoved(db, order, "declined");

    await flowChanged(db, staff.tenant_id, order.patient_id);
    return updated;
  });