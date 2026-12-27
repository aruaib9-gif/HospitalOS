import "server-only";
// Dispensing: pharmacist review, batch picking (first-expiry-first-out), partial
// dispense with the balance owed, controlled-drug countersignature and labels.
//
// Stock only moves when a dispense is released by a pharmacist. A technician can
// prepare it; a controlled drug additionally needs a second authenticated user.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { assertLicensed } from "@/server/hospital/workforce";
import {
  AccessError,
  asList,
  branchScope,
  authorize,
  denyForeign,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import {
  OPEN_STATUSES,
  ensurePharmacySeed,
  ensureReorderDrafts,
  stockOnHandByCode,
  todayISO,
} from "@/server/hospital/pharmacy";
import { flowChanged } from "@/server/hospital/flow";
import { repeatMoved } from "@/server/portal/repeat";
import { patientName } from "@/lib/hospital/format";


async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: unique } }, { limit: 200 }),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

async function loadOrder(db, staff, orderId) {
  const order = await db.DrugOrder.get(orderId).catch(() => null);
  if (!order) throw new AccessError("Prescription not found.", "NOT_FOUND", 404);
  if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "DrugOrder", orderId);
  if (staff.branchIds && order.branch_id && !staff.branchIds.includes(order.branch_id)) {
    await denyForeign(db, staff, "DrugOrder", orderId);
  }
  return order;
}

const owedOf = (order) =>
  Math.max(0, Number(order.quantity || 0) - Number(order.quantity_dispensed || 0));

export const getPharmacyWorkspace = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { module: "pharmacy" });
    await ensurePharmacySeed(db, staff);

    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const [orders, pending, recent, batches, closable] = await Promise.all([
      db.DrugOrder.filter(
        { ...scope, status: { $in: [...OPEN_STATUSES, "draft"] } },
        { sort: "prescribed_at", limit: 120 },
      ),
      db.Dispense.filter(
        { ...scope, status: { $in: ["prepared", "awaiting_countersign"] } },
        { sort: "prepared_at", limit: 60 },
      ),
      db.Dispense.filter(
        { ...scope, status: "completed" },
        { sort: "-completed_at", limit: 15 },
      ),
      db.StockBatch.filter({ tenant_id: staff.tenant_id, status: "in_stock" }, { limit: 600 }),
      db.DrugOrder.filter(
        { ...scope, status: "dispensed" },
        { sort: "-dispensed_at", limit: 20 },
      ),
    ]);

    const today = todayISO();
    const availableByCode = {};
    for (const batch of asList(batches)) {
      if (!batch.expiry_date || batch.expiry_date < today) continue;
      availableByCode[batch.medication_code] =
        (availableByCode[batch.medication_code] || 0) + (Number(batch.quantity) || 0);
    }

    const orderRows = asList(orders);
    const dispenseRows = asList(pending);
    const patients = await patientsById(db, staff.tenant_id, [
      ...orderRows.map((o) => o.patient_id),
      ...dispenseRows.map((d) => d.patient_id),
      ...asList(recent).map((d) => d.patient_id),
      ...asList(closable).map((o) => o.patient_id),
    ]);

    const orderMap = Object.fromEntries(orderRows.map((o) => [o.id, o]));
    const decorate = (order) => ({
      ...order,
      patient_name: patientName(patients[order.patient_id]),
      mrn: patients[order.patient_id]?.mrn || "",
      allergies: patients[order.patient_id]?.allergies || [],
      available: availableByCode[order.medication_code] || 0,
      owed: owedOf(order),
    });

    const queue = orderRows.map(decorate);
    const prepared = dispenseRows.map((dispense) => {
      const order = orderMap[dispense.order_id];
      return {
        ...dispense,
        drug_name: order?.drug_name || "Prescription",
        quantity_owed: order ? owedOf(order) : 0,
        is_controlled: !!order?.is_controlled,
        patient_name: patientName(patients[dispense.patient_id]),
        mrn: patients[dispense.patient_id]?.mrn || "",
      };
    });

    const owedByPatient = new Map();
    for (const row of queue) {
      if (row.owed <= 0) continue;
      const entry = owedByPatient.get(row.patient_id) || {
        patient_id: row.patient_id,
        patient_name: row.patient_name,
        mrn: row.mrn,
        items: [],
        total_units: 0,
      };
      entry.items.push({
        order_id: row.id,
        drug_name: row.drug_name,
        owed: row.owed,
        status: row.status,
      });
      entry.total_units += row.owed;
      owedByPatient.set(row.patient_id, entry);
    }

    return {
      queue,
      prepared,
      recent: asList(recent).map((d) => ({
        ...d,
        patient_name: patientName(patients[d.patient_id]),
        mrn: patients[d.patient_id]?.mrn || "",
        drug_name: orderMap[d.order_id]?.drug_name || "Prescription",
      })),
      closable: asList(closable).map((order) => ({
        ...order,
        patient_name: patientName(patients[order.patient_id]),
        mrn: patients[order.patient_id]?.mrn || "",
      })),
      owed: [...owedByPatient.values()].sort((a, b) => b.total_units - a.total_units),
      stats: {
        to_review: queue.filter((o) => o.status !== "draft" && o.review_status === "pending").length,
        to_dispense: queue.filter((o) => OPEN_STATUSES.includes(o.status)).length,
        prepared: prepared.filter((d) => d.status === "prepared").length,
        awaiting_countersign: prepared.filter((d) => d.status === "awaiting_countersign").length,
        owed_patients: owedByPatient.size,
      },
      permissions: [...(actor?.permissions || [])],
    };
  });

export const getDispenseOptions = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "pharmacy" });
    const order = await loadOrder(db, staff, data.orderId);

    const [batches, products] = await Promise.all([
      db.StockBatch.filter(
        { tenant_id: staff.tenant_id, medication_code: order.medication_code },
        { sort: "expiry_date", limit: 100 },
      ),
      db.Product.filter(
        { tenant_id: staff.tenant_id, medication_code: order.medication_code, is_active: true },
        { sort: "brand_name", limit: 20 },
      ),
    ]);

    const today = todayISO();
    const rows = asList(batches)
      .filter((b) => Number(b.quantity) > 0)
      .map((b) => ({
        ...b,
        expired: !b.expiry_date || b.expiry_date < today,
        dispensible: b.status === "in_stock" && !!b.expiry_date && b.expiry_date >= today,
      }));

    return {
      order: { ...order, owed: owedOf(order) },
      batches: rows,
      products: asList(products),
      today,
      on_hand: (await stockOnHandByCode(db, staff.tenant_id))[order.medication_code] || 0,
    };
  });

// The single place stock leaves the shelf.
async function applyDispense(db, staff, dispense, order, { witness }) {
  const today = todayISO();
  const applied = [];

  for (const allocation of dispense.items || []) {
    const batch = await db.StockBatch.get(allocation.batch_id).catch(() => null);
    if (!batch || batch.tenant_id !== staff.tenant_id) {
      throw new AccessError("That stock batch is no longer available.", "NOT_FOUND", 404);
    }
    if (batch.status !== "in_stock") {
      throw new AccessError(`Batch ${batch.batch_no} is ${batch.status} and cannot be dispensed.`, "BAD_BATCH", 400);
    }
    if (!batch.expiry_date || batch.expiry_date < today) {
      throw new AccessError(`Batch ${batch.batch_no} expired on ${batch.expiry_date}. Expired stock cannot be dispensed.`, "EXPIRED_BATCH", 400);
    }
    const quantity = Number(allocation.quantity) || 0;
    if (quantity <= 0) continue;
    if (quantity > Number(batch.quantity)) {
      throw new AccessError(
        `Only ${batch.quantity} units remain in batch ${batch.batch_no}.`,
        "INSUFFICIENT_STOCK",
        400,
      );
    }

    const balance = Number(batch.quantity) - quantity;
    await db.StockBatch.update(batch.id, { quantity: balance });

    await db.StockMovement.create({
      tenant_id: staff.tenant_id,
      store_id: batch.store_id,
      batch_id: batch.id,
      medication_code: batch.medication_code,
      product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
      type: "dispense",
      quantity: -quantity,
      balance_after: balance,
      reason: `Dispensed on ${dispense.prescription_no}`,
      reference: dispense.prescription_no,
      actor_name: staff.full_name,
      approved_by_name: witness || "",
      unit_cost_kobo: Number(batch.cost_kobo) || 0,
      value_kobo: Math.round(quantity * (Number(batch.cost_kobo) || 0)),
    });

    applied.push({ ...allocation, balance_after: balance });
  }

  const totalQuantity = applied.reduce((sum, a) => sum + (Number(a.quantity) || 0), 0);
  const dispensed = Number(order.quantity_dispensed || 0) + totalQuantity;
  const owed = Math.max(0, Number(order.quantity || 0) - dispensed);
  const status = owed > 0 ? "partially_dispensed" : "dispensed";
  const now = new Date().toISOString();

  const reviewPatch =
    order.review_status === "pending"
      ? {
          review_status: "accepted",
          reviewed_by_id: staff.user_id,
          reviewed_by_name: staff.full_name,
          reviewed_at: now,
        }
      : {};

  const updatedOrder = await db.DrugOrder.update(order.id, {
    quantity_dispensed: dispensed,
    quantity_owed: owed,
    status,
    dispensed_by_id: staff.user_id,
    dispensed_by_name: staff.full_name,
    dispensed_at: now,
    ...reviewPatch,
  });

  const updatedDispense = await db.Dispense.update(dispense.id, {
    status: "completed",
    completed_by_id: staff.user_id,
    completed_by_name: staff.full_name,
    completed_at: now,
    items: applied,
    quantity_total: totalQuantity,
    countersign_by_id: witness ? staff.user_id : dispense.countersign_by_id || "",
    countersign_by_name: witness || dispense.countersign_by_name || "",
    countersign_at: witness ? now : dispense.countersign_at || "",
  });

  if (order.is_controlled) {
    const onHand = (await stockOnHandByCode(db, staff.tenant_id))[order.medication_code] || 0;
    await db.ControlledEntry.create({
      tenant_id: staff.tenant_id,
      branch_id: order.branch_id || "",
      store_id: dispense.items?.[0]?.store_id || "",
      medication_code: order.medication_code,
      generic_name: order.generic_name,
      direction: "out",
      quantity: totalQuantity,
      balance_after: onHand,
      patient_id: order.patient_id,
      patient_mrn: "",
      dispense_id: dispense.id,
      batch_no: (dispense.items || []).map((i) => i.batch_no).join(", "),
      witness_name: witness || "",
      actor_name: staff.full_name,
      recorded_at: now,
      note: `Controlled dispense ${dispense.prescription_no}`,
    });
  }

  await ensureReorderDrafts(db, staff, [order.medication_code]);

  await writeAudit(db, staff, {
    action: "dispense",
    resourceType: "DrugOrder",
    resourceId: order.id,
    patientId: order.patient_id,
    purpose: "dispensing",
    detail: `${order.drug_name}: ${totalQuantity} unit(s) released on ${dispense.prescription_no}${
      owed > 0 ? ` · ${owed} owed` : ""
    }${witness ? ` · countersigned by ${witness}` : ""}`,
  });

  await flowChanged(db, staff.tenant_id, order.patient_id);
  await repeatMoved(db, order, "collected");
  return { dispense: updatedDispense, order: updatedOrder, owed };
}

export const prepareDispense = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      allocations: z
        .array(z.object({ batchId: z.string().min(1), quantity: z.number().min(0.01).max(5000) }))
        .min(1)
        .max(20),
      counselling: z.string().max(400).optional(),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { action: "rx.prepare" });
    const order = await loadOrder(db, staff, data.orderId);

    if (!OPEN_STATUSES.includes(order.status)) {
      throw new AccessError(
        `This prescription is ${order.status} and cannot be dispensed.`,
        "BAD_STATE",
        400,
      );
    }
    if (order.review_status === "queried") {
      throw new AccessError(
        "The pharmacist queried this prescription. The prescriber must respond before it is dispensed.",
        "REVIEW_QUERY",
        400,
      );
    }
    if (order.review_status === "rejected") {
      throw new AccessError("This prescription was rejected by the pharmacist.", "REVIEW_REJECTED", 400);
    }

    const owed = owedOf(order);
    const totalRequested = data.allocations.reduce((sum, a) => sum + Number(a.quantity), 0);
    if (totalRequested <= 0) throw new AccessError("Choose at least one unit to dispense.", "BAD_REQUEST", 400);
    if (totalRequested > owed) {
      throw new AccessError(
        `Only ${owed} unit(s) are owed on this prescription.`,
        "OVER_DISPENSE",
        400,
      );
    }

    const today = todayISO();
    const items = [];
    for (const allocation of data.allocations) {
      const batch = await db.StockBatch.get(allocation.batchId).catch(() => null);
      if (!batch || batch.tenant_id !== staff.tenant_id) {
        throw new AccessError("That stock batch is not available.", "NOT_FOUND", 404);
      }
      if (batch.medication_code !== order.medication_code) {
        throw new AccessError("That batch holds a different medicine.", "BAD_BATCH", 400);
      }
      if (batch.status !== "in_stock") {
        throw new AccessError(`Batch ${batch.batch_no} is ${batch.status}.`, "BAD_BATCH", 400);
      }
      if (!batch.expiry_date || batch.expiry_date < today) {
        throw new AccessError(`Batch ${batch.batch_no} has expired and cannot be dispensed.`, "EXPIRED_BATCH", 400);
      }
      if (Number(allocation.quantity) > Number(batch.quantity)) {
        throw new AccessError(
          `Only ${batch.quantity} units remain in batch ${batch.batch_no}.`,
          "INSUFFICIENT_STOCK",
          400,
        );
      }
      items.push({
        batch_id: batch.id,
        batch_no: batch.batch_no,
        store_id: batch.store_id,
        product_id: batch.product_id || "",
        product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
        brand_name: batch.brand_name || "",
        expiry_date: batch.expiry_date,
        quantity: Number(allocation.quantity),
        unit_cost_kobo: Number(batch.cost_kobo) || 0,
      });
    }

    const now = new Date().toISOString();
    const dispense = await db.Dispense.create({
      tenant_id: staff.tenant_id,
      branch_id: order.branch_id || staff.branch_id || "",
      patient_id: order.patient_id,
      order_id: order.id,
      prescription_no: order.order_number || `RX-${Date.now().toString(36).toUpperCase()}`,
      items,
      quantity_total: totalRequested,
      status: "prepared",
      prepared_by_id: staff.user_id,
      prepared_by_name: staff.full_name,
      prepared_at: now,
      counselling: data.counselling || "",
      note: data.note || "",
    });

    const canRelease = actor?.permissions?.has("rx.dispense");
    const canReview = actor?.permissions?.has("rx.review");

    if (canReview && order.review_status === "pending") {
      await db.DrugOrder.update(order.id, {
        review_status: "accepted",
        reviewed_by_id: staff.user_id,
        reviewed_by_name: staff.full_name,
        reviewed_at: now,
      });
    }

    if (!canRelease) {
      await writeAudit(db, staff, {
        action: "dispense",
        resourceType: "Dispense",
        resourceId: dispense.id,
        patientId: order.patient_id,
        purpose: "dispensing",
        detail: `${order.drug_name}: ${totalRequested} unit(s) prepared, awaiting pharmacist release`,
      });
      return { dispense, needsRelease: true, needsCountersign: false, owed };
    }

    if (order.is_controlled) {
      const held = await db.Dispense.update(dispense.id, { status: "awaiting_countersign" });
      await writeAudit(db, staff, {
        action: "dispense",
        resourceType: "Dispense",
        resourceId: dispense.id,
        patientId: order.patient_id,
        purpose: "controlled drug",
        detail: `${order.drug_name}: prepared, awaiting a second user's sign-off`,
      });
      return { dispense: held, needsRelease: false, needsCountersign: true, owed };
    }

    const result = await applyDispense(db, staff, dispense, order, { witness: null });
    return { ...result, needsRelease: false, needsCountersign: false };
  });

export const completeDispense = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      dispenseId: z.string().min(1),
      counselling: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.dispense" });
    await assertLicensed(db, staff, "releasing a dispense");

    const dispense = await db.Dispense.get(data.dispenseId).catch(() => null);
    if (!dispense) throw new AccessError("Dispense not found.", "NOT_FOUND", 404);
    if (dispense.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Dispense", dispense.id);
    if (dispense.status !== "prepared") {
      throw new AccessError("Only a prepared dispense can be released.", "BAD_STATE", 400);
    }

    const order = await loadOrder(db, staff, dispense.order_id);
    if (order.is_controlled) {
      const held = await db.Dispense.update(dispense.id, { status: "awaiting_countersign" });
      return { dispense: held, needsCountersign: true };
    }

    if (data.counselling) {
      await db.Dispense.update(dispense.id, { counselling: data.counselling });
    }
    return applyDispense(db, staff, { ...dispense, counselling: data.counselling || dispense.counselling }, order, {
      witness: null,
    });
  });

export const countersignDispense = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ dispenseId: z.string().min(1), note: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.dispense" });
    await assertLicensed(db, staff, "releasing a dispense");

    const dispense = await db.Dispense.get(data.dispenseId).catch(() => null);
    if (!dispense) throw new AccessError("Dispense not found.", "NOT_FOUND", 404);
    if (dispense.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Dispense", dispense.id);
    if (dispense.status !== "awaiting_countersign") {
      throw new AccessError("This dispense is not awaiting a second signature.", "BAD_STATE", 400);
    }
    if (dispense.prepared_by_id === staff.user_id) {
      throw new AccessError(
        "A controlled drug needs a second user. Ask a colleague to sign in and countersign.",
        "SECOND_USER_REQUIRED",
        400,
      );
    }

    const order = await loadOrder(db, staff, dispense.order_id);
    const result = await applyDispense(db, staff, dispense, order, { witness: staff.full_name });

    await writeAudit(db, staff, {
      action: "dispense",
      resourceType: "Dispense",
      resourceId: dispense.id,
      patientId: order.patient_id,
      purpose: "controlled drug countersignature",
      detail: `${order.drug_name} countersigned${data.note ? ` — ${data.note}` : ""}`,
    });

    return result;
  });

export const markLabelPrinted = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ dispenseId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "pharmacy" });

    const dispense = await db.Dispense.get(data.dispenseId).catch(() => null);
    if (!dispense) throw new AccessError("Dispense not found.", "NOT_FOUND", 404);
    if (dispense.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "Dispense", dispense.id);

    const updated = await db.Dispense.update(dispense.id, {
      label_printed_at: new Date().toISOString(),
      label_printed_by: staff.full_name,
    });

    await writeAudit(db, staff, {
      action: "print",
      resourceType: "Dispense",
      resourceId: dispense.id,
      patientId: dispense.patient_id,
      purpose: "dispensing label",
      detail: `Label printed for ${dispense.prescription_no}`,
    });

    return updated;
  });

export const listPatientOwed = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "pharmacy" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const orders = asList(
      await db.DrugOrder.filter(
        { tenant_id: staff.tenant_id, patient_id: patient.id, status: { $in: OPEN_STATUSES } },
        { sort: "-prescribed_at", limit: 20 },
      ),
    );

    return {
      items: orders
        .map((order) => ({
          id: order.id,
          drug_name: order.drug_name,
          dose: order.dose,
          frequency: order.frequency,
          owed: Math.max(0, Number(order.quantity || 0) - Number(order.quantity_dispensed || 0)),
          status: order.status,
          prescribed_at: order.prescribed_at,
        }))
        .filter((row) => row.owed > 0),
    };
  });

export const completePrescription = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "rx.dispense" });
    const order = await loadOrder(db, staff, data.orderId);

    if (order.status !== "dispensed") {
      throw new AccessError(
        "Only a fully dispensed prescription can be closed.",
        "BAD_STATE",
        400,
      );
    }

    const updated = await db.DrugOrder.update(order.id, { status: "completed" });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "DrugOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "dispensing",
      detail: `${order.drug_name} closed after dispensing`,
    });

    return updated;
  });