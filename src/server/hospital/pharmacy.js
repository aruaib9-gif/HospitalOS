import "server-only";
// Server-only prescribing helpers: seeding, safety evaluation and the charge.
// Kept out of the browser bundle; the server functions in prescribing.js are the
// only callers.
import { asList, writeAudit } from "@/server/hospital/access";
import {
  ALLERGY_CLASSES,
  INTERACTIONS,
  MEDICATIONS,
  PRODUCTS,
  dosesPerDay,
} from "@/lib/hospital/formulary";
import { ageFrom } from "@/lib/hospital/format";
import { postCharges } from "@/server/hospital/charges";

const LAGOS = "Africa/Lagos";

export const OPEN_STATUSES = ["active", "partially_dispensed", "prescribed"];

export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: LAGOS });
const norm = (value) => (value || "").toString().toLowerCase().trim();

export function licenceState(staff) {
  const expiry = staff.licence_expiry;
  if (!staff.licence_number || !expiry) {
    return {
      ok: false,
      message:
        "Your professional licence number and expiry must be on file before you can prescribe. Ask your administrator to complete them in Staff & roles.",
    };
  }
  if (expiry < todayISO()) {
    return { ok: false, message: `Your professional licence expired on ${expiry}. Prescribing is blocked.` };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Seed: catalogue, brands, one store and opening stock (synthetic only)
// ---------------------------------------------------------------------------

export async function ensurePharmacySeed(db, staff) {
  const existing = asList(await db.Medication.filter({ tenant_id: staff.tenant_id }, { limit: 1 }));
  if (existing.length) {
    const stores = asList(
      await db.PharmacyStore.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { limit: 20 },
      ),
    );
    return { seeded: false, stores };
  }

  const medications = await db.Medication.bulkCreate(
    MEDICATIONS.map((m, index) => ({
      tenant_id: staff.tenant_id,
      code: m.code,
      generic_name: m.generic,
      atc_code: m.atc,
      strength: m.strength,
      form: m.form,
      route: m.route,
      is_controlled: !!m.controlled,
      tall_man: m.tallMan || "",
      ...(m.doseMgPerKg != null ? { dose_mg_per_kg: m.doseMgPerKg } : {}),
      ...(m.maxDailyMgPerKg != null ? { max_daily_mg_per_kg: m.maxDailyMgPerKg } : {}),
      ...(m.maxDailyMgAdult != null ? { max_daily_mg_adult: m.maxDailyMgAdult } : {}),
      ...(m.unitMg != null ? { unit_mg: m.unitMg } : {}),
      pack_size: 1,
      price_kobo: m.priceKobo,
      reorder_level: m.reorderLevel || 0,
      reorder_qty: m.reorderQty || 0,
      is_active: true,
      sort_order: index * 10,
    })),
  );

  const medByCode = Object.fromEntries(asList(medications).map((m) => [m.code, m]));

  const brandRows = [];
  for (const p of PRODUCTS) {
    const med = medByCode[p.code];
    if (!med) continue;
    brandRows.push({
      tenant_id: staff.tenant_id,
      medication_code: p.code,
      generic_name: med.generic_name,
      brand_name: p.brand,
      manufacturer: p.manufacturer,
      nafdac_number: "",
      pack_size: p.packSize,
      price_kobo: p.priceKobo,
      is_active: true,
    });
  }
  const branded = new Set(PRODUCTS.map((p) => p.code));
  for (const med of asList(medications)) {
    if (branded.has(med.code)) continue;
    brandRows.push({
      tenant_id: staff.tenant_id,
      medication_code: med.code,
      generic_name: med.generic_name,
      brand_name: `${med.generic_name} ${med.strength}`,
      manufacturer: "House brand",
      nafdac_number: "",
      pack_size: 1,
      price_kobo: med.price_kobo,
      is_active: true,
    });
  }
  const products = asList(await db.Product.bulkCreate(brandRows));

  const store = await db.PharmacyStore.create({
    tenant_id: staff.tenant_id,
    branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
    name: "Main pharmacy store",
    kind: "main",
    is_active: true,
  });

  // A second store so transfers have somewhere to go from day one.
  const counter = await db.PharmacyStore.create({
    tenant_id: staff.tenant_id,
    branch_id: store.branch_id || "",
    name: "OPD pharmacy counter",
    kind: "pharmacy",
    is_active: true,
  });

  const now = new Date();
  const iso = (days) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const batches = products.map((p, index) => ({
    tenant_id: staff.tenant_id,
    branch_id: store.branch_id || "",
    store_id: store.id,
    product_id: p.id,
    medication_code: p.medication_code,
    generic_name: p.generic_name,
    brand_name: p.brand_name,
    batch_no: `SYN-${String(index + 1).padStart(3, "0")}`,
    nafdac_number: "",
    expiry_date: iso(240 + (index % 5) * 30),
    quantity: 240,
    cost_kobo: Math.round((p.price_kobo || 0) * 0.6),
    status: "in_stock",
    supplier: "Synthetic opening balance",
    received_at: now.toISOString(),
    received_by_name: staff.full_name,
  }));

  // A short-dated batch so the expiry report has something real on a fresh facility.
  const shortDated = products.find((p) => p.medication_code === "paracetamol-500");
  if (shortDated) {
    batches.push({
      tenant_id: staff.tenant_id,
      branch_id: store.branch_id || "",
      store_id: store.id,
      product_id: shortDated.id,
      medication_code: shortDated.medication_code,
      generic_name: shortDated.generic_name,
      brand_name: shortDated.brand_name,
      batch_no: "SYN-SHORT-01",
      nafdac_number: "",
      expiry_date: iso(45),
      quantity: 60,
      cost_kobo: Math.round((shortDated.price_kobo || 0) * 0.6),
      status: "in_stock",
      supplier: "Synthetic opening balance",
      received_at: now.toISOString(),
      received_by_name: staff.full_name,
    });
  }

  // One already-expired batch, so the "cannot be dispensed" rule is visible on a
  // fresh facility instead of only being asserted in code.
  const expiredProduct = products.find((p) => p.medication_code === "ciprofloxacin-500");
  if (expiredProduct) {
    batches.push({
      tenant_id: staff.tenant_id,
      branch_id: store.branch_id || "",
      store_id: store.id,
      product_id: expiredProduct.id,
      medication_code: expiredProduct.medication_code,
      generic_name: expiredProduct.generic_name,
      brand_name: expiredProduct.brand_name,
      batch_no: "SYN-EXPIRED-01",
      nafdac_number: "",
      expiry_date: iso(-10),
      quantity: 24,
      cost_kobo: Math.round((expiredProduct.price_kobo || 0) * 0.6),
      status: "in_stock",
      supplier: "Synthetic opening balance",
      received_at: now.toISOString(),
      received_by_name: staff.full_name,
    });
  }

  await db.StockBatch.bulkCreate(batches);

  return { seeded: true, stores: [store, counter] };
}

// ---------------------------------------------------------------------------
// Safety evaluation
// ---------------------------------------------------------------------------

function allergyAlerts(medication, allergyRows, legacyStrings) {
  const generic = norm(medication.generic_name);
  const entries = [];
  for (const row of allergyRows) {
    if (row.nka) continue;
    entries.push({ substance: row.substance, severity: row.severity || "mild" });
  }
  // Free-text allergies on the patient record are treated as moderate: they
  // interrupt, they do not silently block.
  for (const s of legacyStrings || []) entries.push({ substance: s, severity: "moderate" });

  const alerts = [];
  for (const entry of entries) {
    const substance = norm(entry.substance);
    if (!substance) continue;
    const members = [];
    for (const [group, list] of Object.entries(ALLERGY_CLASSES)) {
      if (substance.includes(group) || list.some((m) => substance.includes(m))) members.push(...list);
    }
    const hit = members.some((m) => generic.includes(m)) || generic.includes(substance);
    if (!hit) continue;

    const severe = ["severe", "life_threatening"].includes(entry.severity);
    alerts.push({
      code: severe ? "allergy_severe" : "allergy_moderate",
      tier: severe ? "hard_stop" : "interruptive",
      title: severe ? "Severe allergy — blocked" : "Allergy — confirm before prescribing",
      detail: `${medication.generic_name} belongs to a group the patient is allergic to (${entry.substance}, ${entry.severity.replace("_", " ")}).`,
    });
  }
  return alerts;
}

function interactionAlerts(medication, activeOrders) {
  const generic = norm(medication.generic_name);
  const alerts = [];
  for (const order of activeOrders) {
    const other = norm(order.generic_name);
    for (const rule of INTERACTIONS) {
      const a = norm(rule.a);
      const b = norm(rule.b);
      const pair =
        (generic.includes(a) && other.includes(b)) || (generic.includes(b) && other.includes(a));
      if (!pair) continue;
      alerts.push({
        code: `interaction_${a.replace(/\W+/g, "_")}_${b.replace(/\W+/g, "_")}`,
        tier: rule.tier,
        title: rule.tier === "interruptive" ? "Interaction — reason required" : "Interaction noted",
        detail: `${medication.generic_name} + ${order.generic_name}: ${rule.note}`,
      });
    }
  }
  return alerts;
}

function duplicateAlerts(medication, activeOrders) {
  const atc4 = (medication.atc_code || "").slice(0, 4);
  if (atc4.length < 4) return [];
  return activeOrders
    .filter(
      (o) =>
        o.atc_code &&
        o.atc_code.slice(0, 4) === atc4 &&
        norm(o.generic_name) !== norm(medication.generic_name),
    )
    .map((o) => ({
      code: "duplicate_therapy",
      tier: "interruptive",
      title: "Duplicate therapy — reason required",
      detail: `${o.generic_name} (${o.atc_code}) is already active in the same therapeutic class (ATC ${atc4}).`,
    }));
}

function doseCheck({ medication, doseValue, doseUnit, perDay, weightKg }) {
  const mgPerDose =
    doseUnit === "mg"
      ? doseValue
      : doseUnit === "mcg"
        ? doseValue / 1000
        : ["tablet", "capsule", "sachet"].includes(doseUnit) && medication.unit_mg
          ? doseValue * medication.unit_mg
          : null;

  const dailyMg = mgPerDose != null && perDay > 0 ? Number((mgPerDose * perDay).toFixed(2)) : null;
  const alerts = [];

  let maxDailyMg = null;
  if (weightKg && medication.max_daily_mg_per_kg) {
    maxDailyMg = Number((medication.max_daily_mg_per_kg * weightKg).toFixed(1));
  } else if (medication.max_daily_mg_adult) {
    maxDailyMg = medication.max_daily_mg_adult;
  }

  if (dailyMg && maxDailyMg && dailyMg > maxDailyMg) {
    alerts.push({
      code: "dose_max_exceeded",
      tier: "hard_stop",
      title: "Maximum daily dose exceeded",
      detail: `${dailyMg} mg a day is above the limit of ${maxDailyMg} mg a day${weightKg ? ` for a ${weightKg} kg patient` : ""}.`,
    });
  }

  const suggestedMg =
    weightKg && medication.dose_mg_per_kg
      ? Number((medication.dose_mg_per_kg * weightKg).toFixed(1))
      : null;

  return { alerts, dailyMg, maxDailyMg, suggestedMg, mgPerDose };
}

export async function evaluatePrescription(
  db,
  staff,
  { medication, patient, encounter, doseValue, doseUnit, frequency },
) {
  const [allergyRows, activeOrders] = await Promise.all([
    db.Allergy.filter({ tenant_id: staff.tenant_id, patient_id: patient.id }, { limit: 40 }),
    db.DrugOrder.filter(
      { tenant_id: staff.tenant_id, patient_id: patient.id, status: { $in: OPEN_STATUSES } },
      { sort: "-prescribed_at", limit: 40 },
    ),
  ]);

  const weightKg = Number(encounter?.vitals?.weight_kg) || null;
  const ageYears = ageFrom(patient.birth_date);
  const perDay = dosesPerDay(frequency);

  const alerts = [
    ...allergyAlerts(medication, asList(allergyRows), patient.allergies),
    ...interactionAlerts(medication, asList(activeOrders)),
    ...duplicateAlerts(medication, asList(activeOrders)),
  ];

  if (medication.is_controlled) {
    alerts.push({
      code: "controlled_drug",
      tier: "passive",
      title: "Controlled drug",
      detail:
        "Dispensing needs a pharmacist and a second user's sign-off; the register balance is updated.",
    });
  }

  // A child whose dose is weight-based must have a recorded weight: guessing one
  // is how a tenfold error reaches a small patient.
  if (ageYears !== null && ageYears < 12 && medication.dose_mg_per_kg && !weightKg) {
    alerts.push({
      code: "weight_missing",
      tier: "hard_stop",
      title: "Weight not recorded",
      detail: "Record the child's weight in vitals before prescribing a weight-based dose.",
    });
  }

  const dose = doseCheck({ medication, doseValue, doseUnit, perDay, weightKg });
  alerts.push(...dose.alerts);

  const mgPerKg =
    weightKg && dose.mgPerDose ? Number((dose.mgPerDose / weightKg).toFixed(2)) : null;

  return {
    alerts,
    weightKg,
    ageYears,
    dailyMg: dose.dailyMg,
    maxDailyMg: dose.maxDailyMg,
    suggestedMg: dose.suggestedMg,
    mgPerKg,
    perDay,
  };
}

// ---------------------------------------------------------------------------
// Charge: a pharmacy line on the open invoice for the visit, else a new invoice.
// ---------------------------------------------------------------------------

export async function raiseCharge(db, staff, order, unitPriceKobo) {
  const quantity = Number(order.quantity) || 0;
  const lineTotal = Math.round(quantity * (Number(unitPriceKobo) || 0));
  if (quantity <= 0 || lineTotal <= 0) return { invoice: null, lineTotal };

  const patient = await db.Patient.get(order.patient_id).catch(() => null);
  if (!patient) return { invoice: null, lineTotal };
  const encounter = order.encounter_id
    ? await db.Encounter.get(order.encounter_id).catch(() => null)
    : null;

  const result = await postCharges(db, staff, {
    patient,
    encounter,
    source: { type: "pharmacy", id: order.id, label: order.order_number || "" },
    lines: [
      {
        code: order.medication_code || "",
        name: `${order.drug_name} × ${quantity}`,
        category: "pharmacy",
        quantity,
        baseKobo: Number(unitPriceKobo) || 0,
        sourceId: order.id,
      },
    ],
    note: "Pharmacy charges",
  });

  return { invoice: result.invoice, lineTotal };
}

// ---------------------------------------------------------------------------
// Stock helpers shared by dispensing and the stock dashboard
// ---------------------------------------------------------------------------

// Units on hand per catalogue code, counting only in-stock, unexpired batches.
export async function stockOnHandByCode(db, tenantId) {
  const batches = asList(
    await db.StockBatch.filter(
      { tenant_id: tenantId, status: "in_stock" },
      { limit: 600 },
    ),
  );
  const today = todayISO();
  const onHand = {};
  for (const batch of batches) {
    if (!batch.expiry_date || batch.expiry_date < today) continue;
    const code = batch.medication_code;
    onHand[code] = (onHand[code] || 0) + (Number(batch.quantity) || 0);
  }
  return onHand;
}

// A medicine at or below its reorder level raises one draft purchase request,
// never a duplicate while an earlier draft or submission is still open.
export async function ensureReorderDrafts(db, staff, codes) {
  const unique = [...new Set((codes || []).filter(Boolean))];
  if (!unique.length) return [];

  const [medications, onHand, openRequests] = await Promise.all([
    db.Medication.filter(
      { tenant_id: staff.tenant_id, code: { $in: unique } },
      { limit: 100 },
    ),
    stockOnHandByCode(db, staff.tenant_id),
    db.PurchaseRequest.filter(
      { tenant_id: staff.tenant_id, status: { $in: ["draft", "submitted"] } },
      { limit: 200 },
    ),
  ]);

  const open = new Set(asList(openRequests).map((r) => r.medication_code));
  const created = [];
  for (const medication of asList(medications)) {
    const level = Number(medication.reorder_level) || 0;
    if (level <= 0) continue;
    const available = onHand[medication.code] || 0;
    if (available > level) continue;
    if (open.has(medication.code)) continue;

    const request = await db.PurchaseRequest.create({
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || "",
      store_id: "",
      medication_code: medication.code,
      generic_name: medication.generic_name,
      quantity: Number(medication.reorder_qty) || level * 2,
      reorder_level: level,
      status: "draft",
      raised_by_name: staff.full_name,
      raised_at: new Date().toISOString(),
      note: `Raised automatically: ${available} on hand against a reorder level of ${level}.`,
    });
    created.push(request);

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "PurchaseRequest",
      resourceId: request.id,
      purpose: "stock control",
      detail: `${medication.generic_name} at ${available} units (reorder level ${level}); draft purchase request raised.`,
    });
  }
  return created;
}