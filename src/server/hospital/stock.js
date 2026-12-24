import "server-only";
// Stock control: stores, batches, goods receipt, transfers, adjustments, expiry,
// reorder levels and the controlled-drug register.
//
// Every movement is written as a StockMovement, so the on-hand figure can always
// be reconstructed from history rather than trusted as a single number.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  writeAudit,
} from "@/server/hospital/access";
import {
  ensurePharmacySeed,
  ensureReorderDrafts,
  stockOnHandByCode,
  todayISO,
} from "@/server/hospital/pharmacy";

// Above this value an adjustment needs a second approver.
export const ADJUST_APPROVAL_KOBO = 5_000_000;

const branchScope = (staff) => (staff.branchIds ? { branch_id: { $in: staff.branchIds } } : {});

const daysAhead = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export const getStockBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, actor } = await authorize(db, context.user, { module: "pharmacy" });
    await ensurePharmacySeed(db, staff);

    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const [batches, medications, stores, controlled, recentOrders, products] = await Promise.all([
      db.StockBatch.filter(scope, { sort: "expiry_date", limit: 500 }),
      db.Medication.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "generic_name", limit: 300 },
      ),
      db.PharmacyStore.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "name", limit: 30 },
      ),
      db.ControlledEntry.filter(scope, { sort: "-recorded_at", limit: 60 }),
      db.DrugOrder.filter(scope, { sort: "-prescribed_at", limit: 300 }),
      db.Product.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "brand_name", limit: 400 },
      ),
    ]);

    const today = todayISO();
    const soon = daysAhead(90);

    const rows = asList(batches).map((batch) => ({
      ...batch,
      expired: !batch.expiry_date || batch.expiry_date < today,
      value_kobo: Math.round((Number(batch.quantity) || 0) * (Number(batch.cost_kobo) || 0)),
    }));

    const onHand = await stockOnHandByCode(db, staff.tenant_id);
    const meds = asList(medications);

    const lowStock = meds
      .filter((m) => Number(m.reorder_level) > 0 && (onHand[m.code] || 0) <= Number(m.reorder_level))
      .map((m) => ({ ...m, on_hand: onHand[m.code] || 0 }))
      .sort((a, b) => a.on_hand - b.on_hand);

    // Seeing the shortfall raises one draft request per medicine (idempotent).
    await ensureReorderDrafts(db, staff, lowStock.map((m) => m.code));

    const requests = asList(
      await db.PurchaseRequest.filter(scope, { sort: "-raised_at", limit: 60 }),
    );

    const expiring = rows
      .filter((b) => b.status === "in_stock" && Number(b.quantity) > 0 && !b.expired && b.expiry_date <= soon)
      .sort((a, b) => (a.expiry_date > b.expiry_date ? 1 : -1));
    const expired = rows.filter((b) => Number(b.quantity) > 0 && b.expired);

    const stockValue = rows
      .filter((b) => b.status === "in_stock" && !b.expired)
      .reduce((sum, b) => sum + b.value_kobo, 0);
    const expiryValue = [...expiring, ...expired].reduce((sum, b) => sum + b.value_kobo, 0);

    const orders = asList(recentOrders);
    const overrides = orders.filter((o) => (o.overrides || []).length > 0);
    const byCode = {};
    for (const order of overrides) {
      for (const override of order.overrides || []) {
        for (const code of String(override.code || "").split(",").filter(Boolean)) {
          byCode[code] = (byCode[code] || 0) + 1;
        }
      }
    }

    const controlledBalances = {};
    for (const entry of asList(controlled)) {
      if (controlledBalances[entry.medication_code]) continue;
      controlledBalances[entry.medication_code] = {
        code: entry.medication_code,
        generic_name: entry.generic_name,
        balance: Number(entry.balance_after) || 0,
        last_at: entry.recorded_at,
      };
    }

    return {
      batches: rows,
      medications: meds,
      products: asList(products),
      stores: asList(stores),
      requests,
      lowStock,
      expiring,
      expired,
      controlled: asList(controlled),
      controlledBalances: Object.values(controlledBalances),
      stock_value_kobo: stockValue,
      expiry_value_kobo: expiryValue,
      safety: {
        prescriptions: orders.length,
        overridden: overrides.length,
        by_code: Object.entries(byCode)
          .map(([code, count]) => ({ code, count }))
          .sort((a, b) => b.count - a.count),
      },
      approval_threshold_kobo: ADJUST_APPROVAL_KOBO,
      permissions: [...(actor?.permissions || [])],
    };
  });

export const receiveStock = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      productId: z.string().min(1),
      storeId: z.string().min(1),
      batchNo: z.string().min(1).max(40),
      expiryDate: z.string().min(8).max(10),
      quantity: z.number().min(1).max(100000),
      costKobo: z.number().int().min(0).max(100_000_000),
      supplier: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "stock.receive" });

    const product = await db.Product.get(data.productId).catch(() => null);
    if (!product || product.tenant_id !== staff.tenant_id) {
      throw new AccessError("That product is not on the facility catalogue.", "NOT_FOUND", 404);
    }
    const store = await db.PharmacyStore.get(data.storeId).catch(() => null);
    if (!store || store.tenant_id !== staff.tenant_id) {
      throw new AccessError("That store was not found.", "NOT_FOUND", 404);
    }
    if (data.expiryDate <= todayISO()) {
      throw new AccessError("Expired stock cannot be received. Check the expiry date on the pack.", "BAD_EXPIRY", 400);
    }

    const medication = (
      asList(
        await db.Medication.filter(
          { tenant_id: staff.tenant_id, code: product.medication_code },
          { limit: 1 },
        ),
      )
    )[0];

    const existing = (
      asList(
        await db.StockBatch.filter(
          {
            tenant_id: staff.tenant_id,
            store_id: store.id,
            product_id: product.id,
            batch_no: data.batchNo.trim().toUpperCase(),
            expiry_date: data.expiryDate,
          },
          { limit: 1 },
        ),
      )
    )[0];

    const now = new Date().toISOString();
    const batchNo = data.batchNo.trim().toUpperCase();
    let batch;

    if (existing) {
      batch = await db.StockBatch.update(existing.id, {
        quantity: Number(existing.quantity) + data.quantity,
        cost_kobo: data.costKobo,
        status: existing.status === "quarantined" ? "quarantined" : "in_stock",
        received_at: now,
        received_by_name: staff.full_name,
      });
    } else {
      batch = await db.StockBatch.create({
        tenant_id: staff.tenant_id,
        branch_id: store.branch_id || staff.branch_id || "",
        store_id: store.id,
        product_id: product.id,
        medication_code: product.medication_code,
        generic_name: product.generic_name,
        brand_name: product.brand_name,
        batch_no: batchNo,
        nafdac_number: product.nafdac_number || "",
        expiry_date: data.expiryDate,
        quantity: data.quantity,
        cost_kobo: data.costKobo,
        status: "in_stock",
        supplier: data.supplier || "",
        received_at: now,
        received_by_name: staff.full_name,
      });
    }

    await db.StockMovement.create({
      tenant_id: staff.tenant_id,
      store_id: store.id,
      batch_id: batch.id,
      medication_code: batch.medication_code,
      product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
      type: "receipt",
      quantity: data.quantity,
      balance_after: Number(batch.quantity),
      reason: data.supplier ? `Goods received from ${data.supplier}` : "Goods received",
      reference: batchNo,
      actor_name: staff.full_name,
      unit_cost_kobo: data.costKobo,
      value_kobo: Math.round(data.quantity * data.costKobo),
    });

    if (medication?.is_controlled) {
      await db.ControlledEntry.create({
        tenant_id: staff.tenant_id,
        branch_id: store.branch_id || "",
        store_id: store.id,
        medication_code: batch.medication_code,
        generic_name: batch.generic_name,
        direction: "in",
        quantity: data.quantity,
        balance_after: (await stockOnHandByCode(db, staff.tenant_id))[batch.medication_code] || 0,
        batch_no: batchNo,
        actor_name: staff.full_name,
        recorded_at: now,
        note: "Goods received",
      });
    }

    await writeAudit(db, staff, {
      action: "receive",
      resourceType: "StockBatch",
      resourceId: batch.id,
      purpose: "stock control",
      detail: `${data.quantity} × ${batch.generic_name} ${batch.brand_name} received (batch ${batchNo}, expires ${data.expiryDate})`,
    });

    return batch;
  });

export const transferStock = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      batchId: z.string().min(1),
      toStoreId: z.string().min(1),
      quantity: z.number().min(1).max(100000),
      reason: z.string().min(3).max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "stock.transfer" });

    const batch = await db.StockBatch.get(data.batchId).catch(() => null);
    if (!batch) throw new AccessError("Batch not found.", "NOT_FOUND", 404);
    if (batch.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "StockBatch", batch.id);
    if (batch.store_id === data.toStoreId) {
      throw new AccessError("Choose a different destination store.", "BAD_REQUEST", 400);
    }
    if (batch.status !== "in_stock" || !batch.expiry_date || batch.expiry_date < todayISO()) {
      throw new AccessError("Only unexpired, in-stock batches can be transferred.", "BAD_BATCH", 400);
    }
    if (data.quantity > Number(batch.quantity)) {
      throw new AccessError(`Only ${batch.quantity} units are in this batch.`, "INSUFFICIENT_STOCK", 400);
    }

    const destination = await db.PharmacyStore.get(data.toStoreId).catch(() => null);
    if (!destination || destination.tenant_id !== staff.tenant_id) {
      throw new AccessError("That destination store was not found.", "NOT_FOUND", 404);
    }

    const now = new Date().toISOString();
    const remaining = Number(batch.quantity) - data.quantity;
    await db.StockBatch.update(batch.id, { quantity: remaining });

    const match = (
      asList(
        await db.StockBatch.filter(
          {
            tenant_id: staff.tenant_id,
            store_id: destination.id,
            product_id: batch.product_id || "",
            batch_no: batch.batch_no,
            expiry_date: batch.expiry_date,
          },
          { limit: 1 },
        ),
      )
    )[0];

    let arrived;
    if (match) {
      arrived = await db.StockBatch.update(match.id, {
        quantity: Number(match.quantity) + data.quantity,
      });
    } else {
      arrived = await db.StockBatch.create({
        tenant_id: staff.tenant_id,
        branch_id: destination.branch_id || "",
        store_id: destination.id,
        product_id: batch.product_id || "",
        medication_code: batch.medication_code,
        generic_name: batch.generic_name,
        brand_name: batch.brand_name,
        batch_no: batch.batch_no,
        nafdac_number: batch.nafdac_number || "",
        expiry_date: batch.expiry_date,
        quantity: data.quantity,
        cost_kobo: batch.cost_kobo,
        status: "in_stock",
        supplier: batch.supplier || "",
        received_at: now,
        received_by_name: staff.full_name,
      });
    }

    const base = {
      tenant_id: staff.tenant_id,
      medication_code: batch.medication_code,
      product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
      quantity: data.quantity,
      reason: `Transfer: ${data.reason}`,
      reference: batch.batch_no,
      actor_name: staff.full_name,
      unit_cost_kobo: Number(batch.cost_kobo) || 0,
      value_kobo: Math.round(data.quantity * (Number(batch.cost_kobo) || 0)),
    };
    await db.StockMovement.create({
      ...base,
      store_id: batch.store_id,
      batch_id: batch.id,
      type: "transfer_out",
      quantity: -data.quantity,
      balance_after: remaining,
    });
    await db.StockMovement.create({
      ...base,
      store_id: destination.id,
      batch_id: arrived.id,
      type: "transfer_in",
      balance_after: Number(arrived.quantity),
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StockBatch",
      resourceId: batch.id,
      purpose: "stock control",
      detail: `${data.quantity} × ${batch.generic_name} transferred to ${destination.name}. ${data.reason}`,
    });

    return arrived;
  });

export const adjustStock = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      batchId: z.string().min(1),
      quantityDelta: z.number().int().min(-100000).max(100000),
      kind: z.enum(["adjustment", "write_off", "return"]),
      reason: z.string().min(5).max(300),
      approvedByName: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "stock.adjust" });

    const batch = await db.StockBatch.get(data.batchId).catch(() => null);
    if (!batch) throw new AccessError("Batch not found.", "NOT_FOUND", 404);
    if (batch.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "StockBatch", batch.id);
    if (!data.quantityDelta) throw new AccessError("Enter a quantity to add or remove.", "BAD_REQUEST", 400);

    const value = Math.abs(data.quantityDelta) * (Number(batch.cost_kobo) || 0);
    let approvedBy = "";
    if (value >= ADJUST_APPROVAL_KOBO) {
      const name = (data.approvedByName || "").trim();
      if (!name || name.toLowerCase() === staff.full_name.toLowerCase()) {
        throw new AccessError(
          `An adjustment worth ${(value / 100).toFixed(2)} NGN needs a second approver.`,
          "APPROVAL_REQUIRED",
          400,
        );
      }
      const approver = asList(
        await db.StaffProfile.filter(
          { tenant_id: staff.tenant_id, full_name: name, is_active: true },
          { limit: 1 },
        ),
      )[0];
      if (!approver) {
        throw new AccessError("That approver is not an active staff member.", "BAD_APPROVER", 400);
      }
      approvedBy = approver.full_name;
    }

    const balance = Number(batch.quantity) + data.quantityDelta;
    if (balance < 0) {
      throw new AccessError(`Only ${batch.quantity} units are on hand.`, "INSUFFICIENT_STOCK", 400);
    }

    const updated = await db.StockBatch.update(batch.id, { quantity: balance });

    await db.StockMovement.create({
      tenant_id: staff.tenant_id,
      store_id: batch.store_id,
      batch_id: batch.id,
      medication_code: batch.medication_code,
      product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
      type: data.kind,
      quantity: data.quantityDelta,
      balance_after: balance,
      reason: data.reason,
      reference: batch.batch_no,
      actor_name: staff.full_name,
      approved_by_name: approvedBy,
      unit_cost_kobo: Number(batch.cost_kobo) || 0,
      value_kobo: value,
    });

    if (batch.medication_code) {
      const medication = (
        asList(
          await db.Medication.filter(
            { tenant_id: staff.tenant_id, code: batch.medication_code },
            { limit: 1 },
          ),
        )
      )[0];
      if (medication?.is_controlled) {
        await db.ControlledEntry.create({
          tenant_id: staff.tenant_id,
          branch_id: batch.branch_id || "",
          store_id: batch.store_id,
          medication_code: batch.medication_code,
          generic_name: batch.generic_name,
          direction: "adjustment",
          quantity: Math.abs(data.quantityDelta),
          balance_after: (await stockOnHandByCode(db, staff.tenant_id))[batch.medication_code] || 0,
          batch_no: batch.batch_no,
          witness_name: approvedBy,
          actor_name: staff.full_name,
          recorded_at: new Date().toISOString(),
          note: `${data.kind === "write_off" ? "Write-off" : "Adjustment"}: ${data.reason}`,
        });
      }
    }

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StockBatch",
      resourceId: batch.id,
      purpose: "stock control",
      detail: `${data.kind === "write_off" ? "Wrote off" : "Adjusted"} ${data.quantityDelta} × ${batch.generic_name} (batch ${batch.batch_no}). ${data.reason}${
        approvedBy ? ` · approved by ${approvedBy}` : ""
      }`,
    });

    return updated;
  });

export const setBatchStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      batchId: z.string().min(1),
      status: z.enum(["in_stock", "quarantined", "expired", "recalled"]),
      reason: z.string().min(5).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "stock.adjust" });

    const batch = await db.StockBatch.get(data.batchId).catch(() => null);
    if (!batch) throw new AccessError("Batch not found.", "NOT_FOUND", 404);
    if (batch.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "StockBatch", batch.id);

    const updated = await db.StockBatch.update(batch.id, { status: data.status });

    await db.StockMovement.create({
      tenant_id: staff.tenant_id,
      store_id: batch.store_id,
      batch_id: batch.id,
      medication_code: batch.medication_code,
      product_name: `${batch.generic_name} ${batch.brand_name}`.trim(),
      type: "adjustment",
      quantity: 0,
      balance_after: Number(batch.quantity),
      reason: `Status ${batch.status} → ${data.status}: ${data.reason}`,
      reference: batch.batch_no,
      actor_name: staff.full_name,
      unit_cost_kobo: Number(batch.cost_kobo) || 0,
      value_kobo: 0,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "StockBatch",
      resourceId: batch.id,
      purpose: "stock control",
      detail: `Batch ${batch.batch_no} set to ${data.status}. ${data.reason}`,
    });

    return updated;
  });

export const saveReorderRule = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      medicationCode: z.string().min(1),
      level: z.number().int().min(0).max(100000),
      quantity: z.number().int().min(0).max(100000),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "stock.approve" });

    const medication = (
      asList(
        await db.Medication.filter(
          { tenant_id: staff.tenant_id, code: data.medicationCode },
          { limit: 1 },
        ),
      )
    )[0];
    if (!medication) throw new AccessError("Medicine not found.", "NOT_FOUND", 404);

    const updated = await db.Medication.update(medication.id, {
      reorder_level: data.level,
      reorder_qty: data.quantity,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Medication",
      resourceId: medication.id,
      purpose: "stock control",
      detail: `${medication.generic_name} reorder level set to ${data.level}, quantity ${data.quantity}`,
    });

    return updated;
  });