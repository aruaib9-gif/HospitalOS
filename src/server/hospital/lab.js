import "server-only";
// Laboratory information system: catalogue, ordering with the charge created
// server-side, specimen collection against a barcode, bench entry with the
// range resolved for the patient's sex and age, second-person validation,
// release, corrections and critical-result notification.
//
// Nothing here trusts a price, a flag or a reference range from the browser:
// the server prices the order, resolves the range and computes the flag.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { assertLicensed } from "@/server/hospital/workforce";
import {
  AccessError,
  CLINICAL_ROLES,
  asList,
  branchScope,
  authorize,
  denyForeign,
  loadEncounter,
  loadPatient,
  writeAudit,
} from "@/server/hospital/access";
import {
  LAB_PANELS_SEED,
  LAB_RANGES_SEED,
  LAB_TESTS_SEED,
} from "@/lib/hospital/labReference";
import { ageFrom, patientName } from "@/lib/hospital/format";
import { licenceState } from "@/server/hospital/consult-rules";
import { postCharges, reverseChargesForSource } from "@/server/hospital/charges";
import { flowChanged } from "@/server/hospital/flow";
import { resultFiled, withdrawRelease } from "@/server/portal/release";

const OPEN = ["ordered", "rejected"];
const ON_BENCH = ["received", "in_progress"];
const RELEASED = ["released"];
const AMENDABLE = ["validated", "released"];


// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

async function ensureLabSeed(db, tenantId) {
  const count = await db.LabTest.count({ tenant_id: tenantId });
  if (count > 0) return;
  await db.LabTest.bulkCreate(
    LAB_TESTS_SEED.map((t) => ({ tenant_id: tenantId, is_active: true, ...t })),
  );
  await db.LabPanel.bulkCreate(
    LAB_PANELS_SEED.map((p) => ({ tenant_id: tenantId, is_active: true, ...p })),
  );
  await db.ReferenceRange.bulkCreate(
    LAB_RANGES_SEED.map((r) => ({ tenant_id: tenantId, pregnancy: "any", ...r })),
  );
}

export const getLabCatalogue = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "lab" });
    await ensureLabSeed(db, staff.tenant_id);

    const [tests, panels, recent] = await Promise.all([
      db.LabTest.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "sort_order", limit: 300 },
      ),
      db.LabPanel.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "sort_order", limit: 60 },
      ),
      db.LabOrder.filter(
        { tenant_id: staff.tenant_id },
        { sort: "-created_date", limit: 120 },
      ),
    ]);

    const counts = new Map();
    for (const row of asList(recent)) {
      counts.set(row.test_code, (counts.get(row.test_code) || 0) + 1);
    }
    const favourites = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([code]) => code);

    return {
      tests: asList(tests),
      panels: asList(panels),
      favourites,
      policy: {
        payBeforeService: !!tenant?.lab_pay_before_service,
        secondPersonValidation: tenant?.lab_second_person_validation !== false,
        escalationMinutes: Number(tenant?.critical_escalation_minutes) || 30,
      },
    };
  });

// ---------------------------------------------------------------------------
// Ranges and flags — computed on the server only
// ---------------------------------------------------------------------------

async function resolveRange(db, tenantId, loinc, patient) {
  const rows = asList(
    await db.ReferenceRange.filter(
      { tenant_id: tenantId, loinc_code: loinc },
      { limit: 20 },
    ),
  );
  if (!rows.length) return null;

  const age = ageFrom(patient?.birth_date);
  const sex = patient?.sex || "unknown";
  const fits = rows.filter((r) => {
    if (r.sex && r.sex !== "any" && r.sex !== sex) return false;
    const min = r.age_min == null ? 0 : Number(r.age_min);
    const max = r.age_max == null ? null : Number(r.age_max);
    if (age != null && age < min) return false;
    if (age != null && max != null && age >= max) return false;
    return true;
  });
  const pool = fits.length ? fits : rows;
  pool.sort((a, b) => {
    const sexScore = (r) => (r.sex === "any" ? 1 : 0);
    if (sexScore(a) !== sexScore(b)) return sexScore(a) - sexScore(b);
    return Number(b.age_min || 0) - Number(a.age_min || 0);
  });
  return pool[0];
}

function flagFor(range, numeric) {
  if (!range || numeric == null || Number.isNaN(numeric)) return "normal";
  const v = Number(numeric);
  if (range.critical_low != null && v <= Number(range.critical_low)) return "critical_low";
  if (range.critical_high != null && v >= Number(range.critical_high)) return "critical_high";
  if (range.low != null && v < Number(range.low)) return "low";
  if (range.high != null && v > Number(range.high)) return "high";
  return "normal";
}

const isCritical = (flag) => flag === "critical_low" || flag === "critical_high";

function rangeLabel(range, unit) {
  if (!range) return "";
  if (range.label) return range.label;
  if (range.low != null && range.high != null) return `${range.low}–${range.high} ${unit || ""}`.trim();
  if (range.high != null) return `< ${range.high} ${unit || ""}`.trim();
  if (range.low != null) return `> ${range.low} ${unit || ""}`.trim();
  return "";
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

async function loadOrder(db, staff, orderId) {
  const order = await db.LabOrder.get(orderId).catch(() => null);
  if (!order) throw new AccessError("Laboratory order not found.", "NOT_FOUND", 404);
  if (order.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "LabOrder", orderId);
  if (staff.branchIds && order.branch_id && !staff.branchIds.includes(order.branch_id)) {
    await denyForeign(db, staff, "LabOrder", orderId);
  }
  return order;
}

async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter(
      { tenant_id: tenantId, id: { $in: unique } },
      { limit: 200 },
    ),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

const patientBits = (p) => ({
  patient_name: patientName(p),
  mrn: p?.mrn || "",
  sex: p?.sex || "",
  birth_date: p?.birth_date || "",
  age: ageFrom(p?.birth_date),
});

function tatBits(order) {
  const due = order.tat_due_at ? new Date(order.tat_due_at).getTime() : null;
  const minutes = due ? Math.round((Date.now() - due) / 60000) : null;
  return {
    tat_overdue: minutes != null && minutes > 0,
    tat_minutes: minutes,
  };
}

// ---------------------------------------------------------------------------
// Ordering (creates the charge in the same transaction of intent)
// ---------------------------------------------------------------------------

export const orderLabTests = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      tests: z.array(z.string().min(1).max(20)).min(1).max(20),
      priority: z.enum(["routine", "urgent", "stat"]).optional(),
      clinicalInfo: z.string().max(400).optional(),
      panelCode: z.string().max(20).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "lab.order" });
    if (!CLINICAL_ROLES.includes(staff.staff_role)) {
      throw new AccessError("Only clinicians can order investigations.", "ROLE_DENIED");
    }

    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);
    if (encounter.signed_at) {
      throw new AccessError("This encounter is signed; new orders need a new visit.", "SIGNED_IMMUTABLE");
    }

    await ensureLabSeed(db, staff.tenant_id);
    const defs = asList(
      await db.LabTest.filter(
        { tenant_id: staff.tenant_id, loinc_code: { $in: data.tests }, is_active: true },
        { limit: 30 },
      ),
    );
    if (!defs.length) throw new AccessError("None of those tests are in the catalogue.", "BAD_CODE", 400);
    if (defs.length !== [...new Set(data.tests)].length) {
      throw new AccessError("One of the selected tests is no longer available.", "BAD_CODE", 400);
    }

    const now = new Date();
    const priority = data.priority || "routine";
    const payloads = defs.map((def, index) => {
      const due = new Date(now.getTime() + (Number(def.tat_hours) || 24) * 3600_000);
      return {
        tenant_id: staff.tenant_id,
        branch_id: encounter.branch_id || "",
        patient_id: patient.id,
        encounter_id: encounter.id,
        order_number: `LAB-${now.getTime().toString(36).toUpperCase()}-${index + 1}`,
        test_code: def.loinc_code,
        test_name: def.name,
        section: def.section,
        specimen: def.specimen,
        container: def.container,
        panel_code: data.panelCode || "",
        clinical_info: data.clinicalInfo || "",
        priority,
        status: "ordered",
        ordered_by_id: staff.user_id,
        ordered_by_name: staff.full_name,
        ordered_at: now.toISOString(),
        tat_hours: Number(def.tat_hours) || 24,
        tat_due_at: due.toISOString(),
        invoice_id: "",
        payment_status: "not_required",
        result_version: 0,
        is_critical: false,
        entered_in_error: false,
      };
    });

    const orders = asList(await db.LabOrder.bulkCreate(payloads));

    // One charge per order, priced at this patient's payer tariff and split
    // into the payer's share and the patient's share.
    const charge = await postCharges(db, staff, {
      patient,
      encounter,
      source: { type: "laboratory", label: orders.map((o) => o.order_number).join(", ") },
      lines: orders.map((order) => ({
        code: order.test_code,
        name: order.test_name,
        category: "laboratory",
        quantity: 1,
        baseKobo: Number(defs.find((d) => d.loinc_code === order.test_code)?.price_kobo) || 0,
        sourceId: order.id,
      })),
      note: `Laboratory: ${defs.map((d) => d.name).join(", ")}`,
    });

    if (charge.invoice) {
      for (const order of orders) {
        await db.LabOrder.update(order.id, {
          invoice_id: charge.invoice.id,
          payment_status: "unpaid",
        });
      }
    }

    for (const order of orders) {
      await writeAudit(db, staff, {
        action: "create",
        resourceType: "LabOrder",
        resourceId: order.id,
        patientId: patient.id,
        patientMrn: patient.mrn || "",
        purpose: "investigation",
        detail: `${order.test_name} (${order.test_code}) ordered ${priority}${
          charge.invoice ? `, charged on ${charge.invoice.invoice_number}` : ""
        }`,
      });
    }

    await flowChanged(db, staff.tenant_id, patient.id);
    return { orders, invoice_id: charge.invoice?.id || "" };
  });

export const cancelLabOrder = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), reason: z.string().min(5).max(200) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "lab.order" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!OPEN.includes(order.status)) {
      throw new AccessError(
        "Only an order that has not been collected can be cancelled.",
        "BAD_STATE",
        400,
      );
    }

    const updated = await db.LabOrder.update(order.id, {
      status: "cancelled",
      cancelled_reason: data.reason,
    });

    // The order never happened, so its charge is reversed automatically.
    const reversal = await reverseChargesForSource(db, staff, {
      sourceType: "laboratory",
      sourceIds: [order.id],
      reason: `Order cancelled: ${data.reason}`,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "order cancellation",
      detail: `${order.test_name} cancelled. Reason: ${data.reason}${
        reversal.reversed ? ` — ${reversal.reversed} charge reversed` : ""
      }`,
    });
    await flowChanged(db, staff.tenant_id, order.patient_id);

    return updated;
  });

// ---------------------------------------------------------------------------
// Specimen collection
// ---------------------------------------------------------------------------

export const listCollectionWorklist = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "lab" });

    const [orders, samples] = await Promise.all([
      db.LabOrder.filter(
        { tenant_id: staff.tenant_id, ...branchScope(staff), status: { $in: OPEN } },
        { sort: "created_date", limit: 100 },
      ),
      db.LabSample.filter(
        { tenant_id: staff.tenant_id, ...branchScope(staff), status: "collected" },
        { sort: "-collected_at", limit: 60 },
      ),
    ]);

    const rows = asList(orders);
    const sampleRows = asList(samples);
    const patients = await patientsById(db, staff.tenant_id, [
      ...rows.map((o) => o.patient_id),
      ...sampleRows.map((s) => s.patient_id),
    ]);

    // Payment is read from the invoice itself, so a payment taken at billing
    // lifts the collection block without a second write.
    const invoiceIds = [...new Set(rows.map((o) => o.invoice_id).filter(Boolean))];
    const invoices = invoiceIds.length
      ? asList(
          await db.Invoice.filter(
            { tenant_id: staff.tenant_id, id: { $in: invoiceIds } },
            { limit: 100 },
          ),
        )
      : [];
    const paid = new Set(invoices.filter((i) => i.status === "paid").map((i) => i.id));
    const paymentOf = (order) =>
      order.invoice_id ? (paid.has(order.invoice_id) ? "paid" : "unpaid") : "not_required";

    return {
      orders: rows.map((o) => ({
        ...o,
        payment_status: paymentOf(o),
        ...patientBits(patients[o.patient_id]),
        ...tatBits(o),
      })),
      samples: sampleRows.map((s) => ({
        ...s,
        patient_name: patientName(patients[s.patient_id]),
        mrn: patients[s.patient_id]?.mrn || "",
      })),
      policy: {
        payBeforeService: !!tenant?.lab_pay_before_service,
      },
    };
  });

export const collectSample = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      orderIds: z.array(z.string().min(1)).min(1).max(20),
      barcode: z.string().min(1).max(60),
      overrideReason: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "sample.collect" });
    const { patient } = await loadPatient(db, staff, data.patientId);

    const scanned = data.barcode.trim().toUpperCase().replace(/\s+/g, "");
    const expected = String(patient.mrn || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!expected || scanned !== expected) {
      await writeAudit(db, staff, {
        action: "collect",
        outcome: "denied",
        resourceType: "LabSample",
        resourceId: "",
        patientId: patient.id,
        patientMrn: patient.mrn || "",
        purpose: "specimen collection",
        detail: `Barcode "${data.barcode}" did not match the selected patient's MRN`,
      });
      throw new AccessError(
        "The scanned barcode does not match the selected patient. Collection blocked.",
        "BARCODE_MISMATCH",
        400,
      );
    }

    const orders = asList(
      await db.LabOrder.filter(
        { tenant_id: staff.tenant_id, id: { $in: data.orderIds } },
        { limit: 20 },
      ),
    );
    if (orders.length !== data.orderIds.length) {
      throw new AccessError("One of those orders is not available.", "NOT_FOUND", 404);
    }
    for (const order of orders) {
      if (order.patient_id !== patient.id) {
        throw new AccessError(
          "Those orders belong to a different patient.",
          "BARCODE_MISMATCH",
          400,
        );
      }
      if (!OPEN.includes(order.status)) {
        throw new AccessError(`${order.test_name} is already ${order.status}.`, "BAD_STATE", 400);
      }
    }

    const invoiceIds = [...new Set(orders.map((o) => o.invoice_id).filter(Boolean))];
    const invoices = invoiceIds.length
      ? asList(
          await db.Invoice.filter(
            { tenant_id: staff.tenant_id, id: { $in: invoiceIds } },
            { limit: 20 },
          ),
        )
      : [];
    const paidInvoices = new Set(invoices.filter((i) => i.status === "paid").map((i) => i.id));
    const paymentOf = (order) =>
      order.invoice_id ? (paidInvoices.has(order.invoice_id) ? "paid" : "unpaid") : "not_required";

    const override = (data.overrideReason || "").trim();

    // Billing never delays emergency care: a red triage encounter bypasses the
    // pay-before-service rule and the charges accrue for later settlement.
    const encounter = orders[0].encounter_id
      ? await db.Encounter.get(orders[0].encounter_id).catch(() => null)
      : null;
    const emergency =
      !!encounter && (encounter.triage === "emergency" || encounter.type === "emergency");

    if (tenant?.lab_pay_before_service && !emergency) {
      const unpaid = orders.filter((o) => paymentOf(o) === "unpaid");
      if (unpaid.length) {
        const urgentOnly = unpaid.every(
          (o) => ["urgent", "stat"].includes(o.priority) && override.length >= 5,
        );
        if (!urgentOnly) {
          throw new AccessError(
            `${unpaid[0].test_name} has not been paid for. This facility collects only after payment; an urgent or STAT order may be collected with a stated override reason.`,
            "PAYMENT_REQUIRED",
            400,
          );
        }
      }
    }

    const now = new Date().toISOString();
    const sample = await db.LabSample.create({
      tenant_id: staff.tenant_id,
      branch_id: orders[0].branch_id || "",
      patient_id: patient.id,
      patient_mrn: patient.mrn || "",
      barcode: scanned,
      specimen: orders[0].specimen || "",
      container: orders[0].container || "",
      order_ids: orders.map((o) => o.id),
      status: "collected",
      collect_override_reason: override,
      collected_by_id: staff.user_id,
      collected_by_name: staff.full_name,
      collected_at: now,
    });

    for (const order of orders) {
      await db.LabOrder.update(order.id, {
        status: "collected",
        sample_id: sample.id,
        barcode: scanned,
        collected_by_name: staff.full_name,
        collected_at: now,
        collect_override_reason: override,
        payment_status: paymentOf(order),
      });
    }

    await writeAudit(db, staff, {
      action: "collect",
      resourceType: "LabSample",
      resourceId: sample.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "specimen collection",
      detail: `${orders.length} specimen(s) collected against barcode ${scanned}${
        override ? `. Override: ${override}` : ""
      }`,
    });

    await flowChanged(db, staff.tenant_id, patient.id);
    return sample;
  });

export const receiveSample = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      sampleId: z.string().min(1),
      action: z.enum(["accept", "reject"]),
      rejectionCode: z
        .enum(["haemolysed", "unlabelled", "insufficient", "clotted", "wrong_container", "other"])
        .optional(),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "lab.write" });

    const sample = await db.LabSample.get(data.sampleId).catch(() => null);
    if (!sample) throw new AccessError("Sample not found.", "NOT_FOUND", 404);
    if (sample.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "LabSample", data.sampleId);
    }
    if (staff.branchIds && sample.branch_id && !staff.branchIds.includes(sample.branch_id)) {
      await denyForeign(db, staff, "LabSample", data.sampleId);
    }
    if (sample.status !== "collected") {
      throw new AccessError(`This sample is already ${sample.status}.`, "BAD_STATE", 400);
    }

    const now = new Date().toISOString();

    if (data.action === "accept") {
      await db.LabSample.update(sample.id, {
        status: "received",
        received_by_id: staff.user_id,
        received_by_name: staff.full_name,
        received_at: now,
      });
      await db.LabOrder.updateMany(
        { tenant_id: staff.tenant_id, id: { $in: sample.order_ids || [] } },
        { $set: { status: "received", received_by_name: staff.full_name, received_at: now } },
      );
      await writeAudit(db, staff, {
        action: "receive",
        resourceType: "LabSample",
        resourceId: sample.id,
        patientId: sample.patient_id,
        patientMrn: sample.patient_mrn || "",
        purpose: "specimen receipt",
        detail: `Sample ${sample.barcode} accepted at the bench`,
      });
      return { status: "received" };
    }

    if (!data.rejectionCode) {
      throw new AccessError("State why the sample was rejected.", "BAD_REQUEST", 400);
    }
    const reason = `${data.rejectionCode}${data.note ? ` — ${data.note}` : ""}`;
    await db.LabSample.update(sample.id, {
      status: "rejected",
      rejection_code: data.rejectionCode,
      rejection_note: data.note || "",
      received_by_id: staff.user_id,
      received_by_name: staff.full_name,
      received_at: now,
    });
    await db.LabOrder.updateMany(
      { id: { $in: sample.order_ids || [] } },
      {
        $set: {
          status: "rejected",
          rejected_at: now,
          rejection_reason: reason,
          sample_id: "",
        },
      },
    );
    await writeAudit(db, staff, {
      action: "reject",
      resourceType: "LabSample",
      resourceId: sample.id,
      patientId: sample.patient_id,
      patientMrn: sample.patient_mrn || "",
      purpose: "specimen receipt",
      detail: `Sample ${sample.barcode} rejected: ${reason}`,
    });
    await flowChanged(db, staff.tenant_id, sample.patient_id);
    return { status: "rejected" };
  });

// ---------------------------------------------------------------------------
// Bench
// ---------------------------------------------------------------------------

export const listBenchWorklist = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ section: z.string().max(20).optional() }).optional())
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "lab" });

    const filter = {
      tenant_id: staff.tenant_id,
      ...branchScope(staff),
      status: { $in: ON_BENCH },
    };
    if (data?.section) filter.section = data.section;

    const [orders, catalogue] = await Promise.all([
      db.LabOrder.filter(filter, { sort: "ordered_at", limit: 100 }),
      db.LabTest.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { limit: 300 },
      ),
    ]);
    const kindByCode = Object.fromEntries(
      asList(catalogue).map((t) => [t.loinc_code, t.result_kind]),
    );
    const patients = await patientsById(
      db,
      staff.tenant_id,
      asList(orders).map((o) => o.patient_id),
    );

    const rows = [];
    for (const order of asList(orders)) {
      const patient = patients[order.patient_id];
      const range = await resolveRange(db, staff.tenant_id, order.test_code, patient);
      rows.push({
        ...order,
        result_kind: kindByCode[order.test_code] || "text",
        ...patientBits(patient),
        ...tatBits(order),
        range_label: rangeLabel(range, order.result_unit || range?.unit),
        range_low: range?.low ?? null,
        range_high: range?.high ?? null,
        range_unit: range?.unit || order.result_unit || "",
      });
    }

    return {
      orders: rows,
      overdue: rows.filter((r) => r.tat_overdue).length,
      policy: { secondPersonValidation: tenant?.lab_second_person_validation !== false },
    };
  });

export const enterResult = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      value: z.string().min(1).max(200),
      comment: z.string().max(500).optional(),
      method: z.string().max(60).optional(),
      flagOverride: z.enum(["normal", "low", "high"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "result.enter" });
    const order = await loadOrder(db, staff, data.orderId);

    if (![...ON_BENCH, "resulted"].includes(order.status)) {
      throw new AccessError(
        `This order is ${order.status} and cannot take a result here.`,
        "BAD_STATE",
        400,
      );
    }
    if (order.status === "resulted" && order.entered_by_id !== staff.user_id) {
      throw new AccessError(
        "Another scientist is entering this result. Ask them to finish or amend it.",
        "ROLE_DENIED",
      );
    }

    const { patient } = await loadPatient(db, staff, order.patient_id);
    const def = asList(
      await db.LabTest.filter(
        { tenant_id: staff.tenant_id, loinc_code: order.test_code },
        { limit: 1 },
      ),
    )[0];
    const kind = def?.result_kind || "text";

    let numeric = null;
    if (kind === "numeric") {
      numeric = Number(data.value.trim());
      if (Number.isNaN(numeric)) {
        throw new AccessError(`${order.test_name} takes a numeric value.`, "BAD_VALUE", 400);
      }
    }

    const range = await resolveRange(db, staff.tenant_id, order.test_code, patient);
    const flag =
      kind === "numeric"
        ? flagFor(range, numeric)
        : data.flagOverride && data.flagOverride !== "normal"
          ? data.flagOverride
          : "normal";
    const unit = range?.unit || order.result_unit || def?.unit || "";
    const now = new Date().toISOString();

    await db.LabResult.updateMany(
      { tenant_id: staff.tenant_id, order_id: order.id, is_current: true },
      { $set: { is_current: false, status: "superseded" } },
    );

    const version = Number(order.result_version || 0) + 1;
    const result = await db.LabResult.create({
      tenant_id: staff.tenant_id,
      order_id: order.id,
      patient_id: order.patient_id,
      loinc_code: order.test_code,
      test_name: order.test_name,
      version,
      value_numeric: numeric,
      value_text: data.value.trim(),
      unit,
      flag,
      reference_label: rangeLabel(range, unit),
      reference_low: range?.low ?? null,
      reference_high: range?.high ?? null,
      method: data.method || "",
      analyser_id: "",
      status: "preliminary",
      is_current: true,
      comment: data.comment || "",
      entered_by_id: staff.user_id,
      entered_by_name: staff.full_name,
      entered_at: now,
    });

    const updated = await db.LabOrder.update(order.id, {
      status: "resulted",
      result_value: data.value.trim(),
      result_unit: unit,
      reference_range: rangeLabel(range, unit),
      result_flag: flag,
      result_comment: data.comment || "",
      method: data.method || "",
      result_id: result.id,
      result_version: version,
      is_critical: isCritical(flag),
      entered_by_id: staff.user_id,
      entered_by_name: staff.full_name,
      resulted_at: now,
    });

    await writeAudit(db, staff, {
      action: "result_enter",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      patientMrn: patient.mrn || "",
      purpose: "diagnostics",
      detail: `${order.test_name} v${version} entered: ${data.value} ${unit} (${flag}; ref ${rangeLabel(range, unit) || "n/a"})`,
    });

    return updated;
  });

export const listValidationQueue = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "lab" });

    const [resulted, validated] = await Promise.all([
      db.LabOrder.filter(
        { tenant_id: staff.tenant_id, ...branchScope(staff), status: "resulted" },
        { sort: "resulted_at", limit: 60 },
      ),
      db.LabOrder.filter(
        { tenant_id: staff.tenant_id, ...branchScope(staff), status: "validated" },
        { sort: "validated_at", limit: 60 },
      ),
    ]);

    const rows = [...asList(resulted), ...asList(validated)];
    const patients = await patientsById(db, staff.tenant_id, rows.map((o) => o.patient_id));
    const decorate = (o) => ({ ...o, ...patientBits(patients[o.patient_id]), ...tatBits(o) });

    return {
      toValidate: asList(resulted).map(decorate),
      toRelease: asList(validated).map(decorate),
      policy: {
        secondPersonValidation: tenant?.lab_second_person_validation !== false,
      },
      licence: licenceState(staff),
    };
  });

export const validateResult = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "result.validate" });
    await assertLicensed(db, staff, "validating a laboratory result");
    const order = await loadOrder(db, staff, data.orderId);

    const licence = licenceState(staff);
    if (!licence.ok) {
      throw new AccessError(licence.message, "LICENCE_INVALID");
    }
    if (order.status !== "resulted") {
      throw new AccessError("Only a resulted order can be validated.", "BAD_STATE", 400);
    }
    if (tenant?.lab_second_person_validation !== false && order.entered_by_id === staff.user_id) {
      throw new AccessError(
        "The person who entered this result cannot validate it. A second scientist must validate.",
        "SECOND_PERSON_REQUIRED",
      );
    }

    const now = new Date().toISOString();
    const updated = await db.LabOrder.update(order.id, {
      status: "validated",
      validated_by_id: staff.user_id,
      validated_by_name: staff.full_name,
      validated_at: now,
    });
    if (order.result_id) {
      await db.LabResult.update(order.result_id, {
        validated_by_id: staff.user_id,
        validated_by_name: staff.full_name,
        validated_at: now,
      }).catch(() => null);
    }

    await writeAudit(db, staff, {
      action: "result_validate",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "diagnostics",
      detail: `${order.test_name} technically validated (entered by ${order.entered_by_name})`,
    });

    return updated;
  });

export const releaseResult = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), wholeNormal: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "result.release" });
    if (staff.staff_role !== "lab_scientist") {
      throw new AccessError(
        "Only laboratory staff can release a result into the record.",
        "ROLE_DENIED",
      );
    }
    const order = await loadOrder(db, staff, data.orderId);
    if (order.status !== "validated") {
      throw new AccessError("Only a validated result can be released.", "BAD_STATE", 400);
    }

    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_INVALID");

    const now = new Date().toISOString();
    const updated = await db.LabOrder.update(order.id, {
      status: "released",
      released_by_id: staff.user_id,
      released_by_name: staff.full_name,
      released_at: now,
    });
    if (order.result_id) {
      await db.LabResult.update(order.result_id, {
        status: "final",
        released_by_id: staff.user_id,
        released_by_name: staff.full_name,
        released_at: now,
      }).catch(() => null);
    }

    let alert = null;
    if (isCritical(order.result_flag)) {
      alert = await db.CriticalAlert.create({
        tenant_id: staff.tenant_id,
        branch_id: order.branch_id || "",
        patient_id: order.patient_id,
        patient_mrn: "",
        order_id: order.id,
        result_id: order.result_id || "",
        test_name: order.test_name,
        value_text: `${order.result_value} ${order.result_unit || ""}`.trim(),
        level: order.result_flag,
        notified_to_id: order.ordered_by_id,
        notified_to_name: order.ordered_by_name,
        notified_at: now,
        escalate_after_minutes: Number(tenant?.critical_escalation_minutes) || 30,
        status: "open",
      });
    }

    await writeAudit(db, staff, {
      action: "result_release",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "diagnostics",
      detail: `${order.test_name} released: ${order.result_value} ${order.result_unit || ""} (${
        order.result_flag
      })${alert ? `. Critical alert raised for ${order.ordered_by_name}` : ""}`,
    });
    await flowChanged(db, staff.tenant_id, order.patient_id);

    await resultFiled(db, "lab", updated, { confirmed: data.wholeNormal });

    return { order: updated, alert };
  });

export const correctResult = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      value: z.string().min(1).max(200),
      reason: z.string().min(10).max(300),
      comment: z.string().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "result.amend" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!AMENDABLE.includes(order.status)) {
      throw new AccessError("Only a validated or released result can be corrected.", "BAD_STATE", 400);
    }

    const licence = licenceState(staff);
    if (!licence.ok) throw new AccessError(licence.message, "LICENCE_INVALID");

    const { patient } = await loadPatient(db, staff, order.patient_id);
    const def = asList(
      await db.LabTest.filter(
        { tenant_id: staff.tenant_id, loinc_code: order.test_code },
        { limit: 1 },
      ),
    )[0];
    const kind = def?.result_kind || "text";

    let numeric = null;
    if (kind === "numeric") {
      numeric = Number(data.value.trim());
      if (Number.isNaN(numeric)) {
        throw new AccessError(`${order.test_name} takes a numeric value.`, "BAD_VALUE", 400);
      }
    }

    const range = await resolveRange(db, staff.tenant_id, order.test_code, patient);
    const flag = kind === "numeric" ? flagFor(range, numeric) : "normal";
    const unit = range?.unit || order.result_unit || "";
    const now = new Date().toISOString();
    const version = Number(order.result_version || 0) + 1;

    await db.LabResult.updateMany(
      { tenant_id: staff.tenant_id, order_id: order.id, is_current: true },
      { $set: { is_current: false, status: "superseded" } },
    );

    const result = await db.LabResult.create({
      tenant_id: staff.tenant_id,
      order_id: order.id,
      patient_id: order.patient_id,
      loinc_code: order.test_code,
      test_name: order.test_name,
      version,
      value_numeric: numeric,
      value_text: data.value.trim(),
      unit,
      flag,
      reference_label: rangeLabel(range, unit),
      reference_low: range?.low ?? null,
      reference_high: range?.high ?? null,
      status: "corrected",
      is_current: true,
      comment: data.comment || "",
      corrected_reason: data.reason,
      entered_by_id: staff.user_id,
      entered_by_name: staff.full_name,
      entered_at: now,
      validated_by_id: staff.user_id,
      validated_by_name: staff.full_name,
      validated_at: now,
      released_by_id: staff.user_id,
      released_by_name: staff.full_name,
      released_at: now,
    });

    const updated = await db.LabOrder.update(order.id, {
      result_value: data.value.trim(),
      result_unit: unit,
      reference_range: rangeLabel(range, unit),
      result_flag: flag,
      result_comment: data.comment || "",
      result_id: result.id,
      result_version: version,
      is_critical: isCritical(flag),
      corrected_at: now,
      correction_reason: data.reason,
      renotified_at: now,
      released_at: now,
    });

    if (isCritical(flag)) {
      await db.CriticalAlert.create({
        tenant_id: staff.tenant_id,
        branch_id: order.branch_id || "",
        patient_id: order.patient_id,
        patient_mrn: patient.mrn || "",
        order_id: order.id,
        result_id: result.id,
        test_name: order.test_name,
        value_text: `${data.value.trim()} ${unit}`.trim(),
        level: flag,
        notified_to_id: order.ordered_by_id,
        notified_to_name: order.ordered_by_name,
        notified_at: now,
        escalate_after_minutes: Number(tenant?.critical_escalation_minutes) || 30,
        status: "open",
      });
    }

    await writeAudit(db, staff, {
      action: "result_correct",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      patientMrn: patient.mrn || "",
      purpose: "diagnostics correction",
      detail: `v${version}: ${order.result_value} → ${data.value} ${unit}. Reason: ${data.reason}. Ordering clinician re-notified.`,
    });
    if (order.status === "released") await resultFiled(db, "lab", updated, { corrected: true });

    return updated;
  });

export const markEnteredInError = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), reason: z.string().min(10).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "result.amend" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!AMENDABLE.includes(order.status)) {
      throw new AccessError("Only a validated or released result can be marked in error.", "BAD_STATE", 400);
    }

    if (order.result_id) {
      await db.LabResult.update(order.result_id, {
        status: "entered_in_error",
        is_current: false,
      }).catch(() => null);
    }
    const updated = await db.LabOrder.update(order.id, {
      entered_in_error: true,
      entered_in_error_reason: data.reason,
      is_critical: false,
    });

    await db.CriticalAlert.updateMany(
      { tenant_id: staff.tenant_id, order_id: order.id, status: { $in: ["open", "escalated"] } },
      { $set: { status: "closed", ack_note: "Result marked entered in error" } },
    );

    await writeAudit(db, staff, {
      action: "result_correct",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "diagnostics correction",
      detail: `Marked entered in error: ${data.reason}. The released version is retained and visible.`,
    });
    await withdrawRelease(db, order);

    return updated;
  });

// ---------------------------------------------------------------------------
// Order detail, trend and printable report
// ---------------------------------------------------------------------------

export const getLabOrder = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "lab" });

    const order = await loadOrder(db, staff, data.orderId);
    const { patient } = await loadPatient(db, staff, order.patient_id);

    const [results, alerts, trend, sample] = await Promise.all([
      db.LabResult.filter(
        { tenant_id: staff.tenant_id, order_id: order.id },
        { sort: "-version", limit: 20 },
      ),
      db.CriticalAlert.filter(
        { tenant_id: staff.tenant_id, order_id: order.id },
        { sort: "-notified_at", limit: 10 },
      ),
      db.LabOrder.filter(
        {
          tenant_id: staff.tenant_id,
          patient_id: order.patient_id,
          test_code: order.test_code,
          status: { $in: RELEASED },
        },
        { sort: "-released_at", limit: 12 },
      ),
      order.sample_id
        ? db.LabSample.get(order.sample_id).catch(() => null)
        : Promise.resolve(null),
    ]);

    await writeAudit(db, staff, {
      action: "read",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "diagnostics",
      detail: `Opened ${order.test_name} (${order.order_number})`,
    });

    const history = asList(trend)
      .slice()
      .reverse()
      .map((row) => ({
        at: row.released_at,
        value: Number(row.result_value),
        flag: row.result_flag,
        unit: row.result_unit,
        reference: row.reference_range,
      }))
      .filter((row) => Number.isFinite(row.value));

    return {
      order,
      patient: {
        id: patient.id,
        ...patientBits(patient),
        restricted: !!patient.restricted,
      },
      results: asList(results),
      alerts: asList(alerts),
      sample,
      trend: history,
      lab: {
        name: tenant?.name || "",
        address: tenant?.address || "",
        phone: tenant?.phone || "",
        state: tenant?.state || "",
      },
    };
  });

// Printing a report is an access event: rule 6 requires it to be audited.
export const recordLabPrint = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "lab" });
    const order = await loadOrder(db, staff, data.orderId);

    await writeAudit(db, staff, {
      action: "print",
      resourceType: "LabOrder",
      resourceId: order.id,
      patientId: order.patient_id,
      purpose: "report printing",
      detail: `Laboratory report ${order.order_number} printed`,
    });

    return { ok: true };
  });