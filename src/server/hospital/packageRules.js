import "server-only";
// Packages behind the scenes: which one pays for a service, and turning an
// instalment into a bill the cashier and the portal can both take money for.
import { asList } from "@/server/hospital/access";
import { dayOf } from "@/lib/hospital/accountCore";
import { everyRow } from "@/server/hospital/account";
import { nextInvoiceNumber } from "@/server/hospital/charges";

export async function livePackages(db, tenantId, patientId) {
  const packages = asList(await db.PatientPackage.filter({ tenant_id: tenantId, patient_id: patientId, status: "active" }, { sort: "valid_to", limit: 20 }));
  if (!packages.length) return { packages: [], used: [] };
  return { packages, used: await everyRow(db.Charge, { tenant_id: tenantId, package_id: { $in: packages.map((p) => p.id) } }) };
}

const changed = (result) => Number(result?.updated ?? result?.modified_count ?? 0) > 0;

// Asking twice gives the same bill.
export async function raiseInstalment(db, instalmentId, byName = "Payment plan") {
  const row = await db.PackageInstalment.get(instalmentId);
  if (row.invoice_id) return db.Invoice.get(row.invoice_id);
  const mine = changed(await db.PackageInstalment.updateMany({ id: row.id, status: "planned" }, { $set: { status: "raised" } }));
  if (!mine) {
    // Someone else is raising it, or stopped half way: use their bill if it exists.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const bills = await everyRow(db.Invoice, { tenant_id: row.tenant_id, patient_id: row.patient_id });
    const found = bills.find((i) => (i.lines || []).some((l) => l.instalment_id === row.id));
    if (found) {
      await db.PackageInstalment.update(row.id, { invoice_id: found.id });
      return found;
    }
  }
  const [pkg, patient, all] = await Promise.all([
    db.PatientPackage.get(row.package_id),
    db.Patient.get(row.patient_id),
    db.PackageInstalment.count({ package_id: row.package_id }),
  ]);
  const name = `${pkg.name}, instalment ${row.number} of ${all}`;
  const invoice = await db.Invoice.create({
    tenant_id: row.tenant_id,
    branch_id: pkg.branch_id || patient.branch_id || "",
    patient_id: row.patient_id,
    encounter_id: "",
    invoice_number: await nextInvoiceNumber(db, row.tenant_id),
    lines: [{ code: "PACKAGE", name, category: "other", quantity: 1, unit_price_kobo: row.amount_kobo, line_total_kobo: row.amount_kobo, package_id: pkg.id, instalment_id: row.id }],
    subtotal_kobo: row.amount_kobo,
    discount_kobo: 0,
    total_kobo: row.amount_kobo,
    paid_kobo: 0,
    balance_kobo: row.amount_kobo,
    patient_due_kobo: row.amount_kobo,
    covered_kobo: 0,
    currency: "NGN",
    payer_type: "self_pay",
    status: "open",
    notes: "Package instalment",
    issued_by_name: byName,
    issued_at: new Date().toISOString(),
  });
  await db.PackageInstalment.update(row.id, { invoice_id: invoice.id });
  return invoice;
}

export async function raiseDueInstalments(db) {
  const due = await everyRow(db.PackageInstalment, { status: "planned", due_date: { $lte: dayOf(new Date().toISOString()) } });
  for (const row of due) await raiseInstalment(db, row.id);
  return due;
}
