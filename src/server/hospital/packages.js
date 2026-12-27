import "server-only";
// Staff side of packages and cover: what is on sale, who has bought what, and
// what the HMO or employer has told us about a patient's plan.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, loadPatient, writeAudit } from "@/server/hospital/access";
import { addMonths, dayOf, packageItems, splitInstalments } from "@/lib/hospital/accountCore";
import { livePackages, raiseInstalment } from "@/server/hospital/packageRules";

const id = z.string().min(1).max(60);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optionalDay = z.union([day, z.literal("")]);
const nowIso = () => new Date().toISOString();

async function services(db, tenantId) {
  const own = { tenant_id: tenantId };
  const [clinics, tariff, tests, scans] = await Promise.all([
    db.Clinic.filter({ ...own, status: "active" }, { sort: "name", limit: 100 }),
    db.TariffItem.filter({ ...own, is_active: true }, { sort: "name", limit: 400 }),
    db.LabTest.filter({ ...own, is_active: true }, { sort: "sort_order", limit: 500 }),
    db.ImagingProcedure.filter({ ...own, is_active: true }, { sort: "sort_order", limit: 500 }),
  ]);
  const rows = [
    ...asList(clinics).map((c) => ({ code: `visit:${c.name}`, name: `${c.name} visit` })),
    ...asList(tariff).map((t) => ({ code: t.code, name: t.name })),
    ...asList(tests).map((t) => ({ code: t.loinc_code, name: t.name })),
    ...asList(scans).map((s) => ({ code: s.code, name: s.name })),
  ];
  return rows.filter((row, index) => row.code && rows.findIndex((r) => r.code === row.code) === index);
}

export const getCarePackages = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "tariff.edit" });
    const [packages, options] = await Promise.all([db.CarePackage.filter({ tenant_id: staff.tenant_id }, { sort: "name", limit: 100 }), services(db, staff.tenant_id)]);
    return { packages: asList(packages), services: options };
  });

export const saveCarePackage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(60),
      name: z.string().trim().min(3).max(80),
      priceKobo: z.number().int().min(100).max(100_000_000_000),
      months: z.number().int().min(1).max(36),
      items: z.array(z.object({ code: z.string().min(1).max(120), quantity: z.number().int().min(1).max(200) })).min(1).max(40),
      confidential: z.boolean(),
      isActive: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "tariff.edit" });
    const names = new Map((await services(db, staff.tenant_id)).map((s) => [s.code, s.name]));
    if (data.items.some((i) => !names.has(i.code))) throw new AccessError("One of the services is no longer on the price list.", "REFUSED", 400);
    if (new Set(data.items.map((i) => i.code)).size !== data.items.length) throw new AccessError("The same service is listed twice.", "REFUSED", 400);
    const fields = { tenant_id: staff.tenant_id, name: data.name, price_kobo: data.priceKobo, months: data.months, items: data.items.map((i) => ({ ...i, name: names.get(i.code) })), confidential: data.confidential, is_active: data.isActive, updated_by_name: staff.full_name };
    let saved;
    if (data.id) {
      const before = await db.CarePackage.get(data.id);
      if (before.tenant_id !== staff.tenant_id) throw new AccessError("Package not found.", "NOT_FOUND", 404);
      saved = await db.CarePackage.update(before.id, fields);
    } else saved = await db.CarePackage.create(fields);
    await writeAudit(db, staff, { action: data.id ? "update" : "create", resourceType: "CarePackage", resourceId: saved.id, purpose: "price list", detail: `${saved.name} at ${(saved.price_kobo / 100).toFixed(2)} NGN` });
    return { ok: true };
  });

// The cashier's view of one patient: packages, what is left on them, and cover.
export const getPatientPackages = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    const own = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const [{ packages, used }, instalments, onSale, cover] = await Promise.all([
      livePackages(db, staff.tenant_id, patient.id),
      db.PackageInstalment.filter({ ...own, status: { $ne: "cancelled" } }, { sort: "due_date", limit: 200 }),
      db.CarePackage.filter({ tenant_id: staff.tenant_id, is_active: true }, { sort: "name", limit: 100 }),
      db.PatientCover.filter(own, { sort: "created_date", limit: 1 }),
    ]);
    const plans = asList(instalments);
    return {
      packages: packages.map((p) => ({ id: p.id, name: p.name, valid_to: p.valid_to, items: packageItems(p, used), planned: plans.filter((i) => i.package_id === p.id && i.status === "planned") })),
      on_sale: asList(onSale).map((p) => ({ id: p.id, name: p.name, price_kobo: p.price_kobo })),
      cover: asList(cover)[0] || null,
      covered: !!patient.payer_type && patient.payer_type !== "self_pay",
    };
  });

export const sellPackage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, carePackageId: id, instalments: z.number().int().min(1).max(24), firstDate: day }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    const sold = await db.CarePackage.get(data.carePackageId);
    if (sold.tenant_id !== staff.tenant_id || !sold.is_active) throw new AccessError("That package is not on sale.", "REFUSED", 400);
    const today = dayOf(nowIso());
    if (data.firstDate < today) throw new AccessError("The first payment cannot be in the past.", "REFUSED", 400);
    const own = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const pkg = await db.PatientPackage.create({ ...own, branch_id: staff.branch_id || patient.branch_id || "", care_package_id: sold.id, name: sold.name, price_kobo: sold.price_kobo, items: sold.items, confidential: !!sold.confidential, valid_from: today, valid_to: addMonths(today, sold.months), status: "active", sold_by_name: staff.full_name });
    const rows = asList(await db.PackageInstalment.bulkCreate(splitInstalments(sold.price_kobo, data.instalments, data.firstDate).map((i) => ({ ...own, ...i, package_id: pkg.id, status: "planned", invoice_id: "" }))));
    const first = rows.find((r) => r.number === 1);
    if (first.due_date === today) await raiseInstalment(db, first.id, staff.full_name);
    await writeAudit(db, staff, { action: "create", resourceType: "PatientPackage", resourceId: pkg.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "billing", detail: `${pkg.name} sold, ${data.instalments} instalment(s)` });
    return { ok: true };
  });

async function ownPackage(db, staff, packageId) {
  const pkg = await db.PatientPackage.get(packageId);
  if (pkg.tenant_id !== staff.tenant_id) throw new AccessError("Package not found.", "NOT_FOUND", 404);
  await loadPatient(db, staff, pkg.patient_id);
  if (pkg.status !== "active") throw new AccessError("This package has ended.", "BAD_STATE", 409);
  return pkg;
}

// The patient wants to pay a later instalment now: it becomes a normal bill.
export const billInstalment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ instalmentId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const row = await db.PackageInstalment.get(data.instalmentId);
    await ownPackage(db, staff, row.package_id);
    const invoice = await raiseInstalment(db, row.id, staff.full_name);
    await writeAudit(db, staff, { action: "create", resourceType: "Invoice", resourceId: invoice.id, patientId: row.patient_id, purpose: "billing", detail: `${invoice.invoice_number} raised for package instalment ${row.number}` });
    return { ok: true };
  });

// For a service given without an order in the system.
export const recordPackageUse = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ packageId: id, code: z.string().min(1).max(120) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const pkg = await ownPackage(db, staff, data.packageId);
    const { used } = await livePackages(db, staff.tenant_id, pkg.patient_id);
    const item = packageItems(pkg, used).find((i) => i.code === data.code);
    if (!item || item.remaining < 1) throw new AccessError("There are none of these left on the package.", "REFUSED", 400);
    if (pkg.valid_to < dayOf(nowIso())) throw new AccessError("This package is out of date.", "REFUSED", 400);
    await db.Charge.create({ tenant_id: staff.tenant_id, branch_id: pkg.branch_id, patient_id: pkg.patient_id, encounter_id: "", source_type: "manual", source_id: "", source_label: "Package", service_code: item.code, service_name: item.name, category: "other", quantity: 1, unit_price_kobo: 0, amount_kobo: 0, covered_kobo: 0, patient_kobo: 0, package_id: pkg.id, package_code: item.code, package_name: pkg.name, status: "paid", invoice_id: "", posted_by_name: staff.full_name, posted_at: nowIso() });
    await writeAudit(db, staff, { action: "update", resourceType: "PatientPackage", resourceId: pkg.id, patientId: pkg.patient_id, purpose: "billing", detail: `One ${item.name} used on ${pkg.name}` });
    return { ok: true };
  });

export const endPackage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ packageId: id }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const pkg = await ownPackage(db, staff, data.packageId);
    await db.PatientPackage.update(pkg.id, { status: "ended", ended_by_name: staff.full_name });
    await db.PackageInstalment.updateMany({ package_id: pkg.id, status: "planned" }, { $set: { status: "cancelled" } });
    await writeAudit(db, staff, { action: "update", resourceType: "PatientPackage", resourceId: pkg.id, patientId: pkg.patient_id, purpose: "billing", detail: `${pkg.name} ended. Instalments not yet billed were cancelled` });
    return { ok: true };
  });

export const saveCover = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, planName: z.string().trim().max(80), from: optionalDay, to: optionalDay, remainingKobo: z.number().int().min(0).max(100_000_000_000).nullable() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    if (data.from && data.to && data.from > data.to) throw new AccessError("The start date must be before the end date.", "REFUSED", 400);
    const own = { tenant_id: staff.tenant_id, patient_id: patient.id };
    const shared = data.remainingKobo !== null;
    const fields = { ...own, plan_name: data.planName, valid_from: data.from, valid_to: data.to, limit_shared: shared, remaining_kobo: shared ? data.remainingKobo : 0, remaining_on: shared ? dayOf(nowIso()) : "", updated_by_name: staff.full_name };
    const before = asList(await db.PatientCover.filter(own, { sort: "created_date", limit: 1 }))[0];
    const saved = before ? await db.PatientCover.update(before.id, fields) : await db.PatientCover.create(fields);
    await writeAudit(db, staff, { action: "update", resourceType: "PatientCover", resourceId: saved.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "billing", detail: "Cover details updated" });
    return { ok: true };
  });
