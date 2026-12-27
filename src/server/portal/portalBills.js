import "server-only";
// Bills, receipts and statements, as the patient or a carer sees them.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { buildStatement } from "@/lib/hospital/accountCore";
import { paymentChoices } from "@/server/hospital/gateway";
import { openBills, readAccount } from "@/server/portal/account";
import { billPrivacy, shapeAccount, statementLabel } from "@/lib/portal/billCore";
import { billPdf, patientMark, receiptPdf, statementPdf } from "@/server/portal/pdf";
import { auditPortal, requireFresh, today } from "@/server/portal/portal";
import { facility } from "@/server/portal/record";

const id = z.string().min(1).max(60);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function coverOf(db, own) {
  const patient = await db.Patient.get(own.patient_id);
  if (!patient.payer_type || patient.payer_type === "self_pay") return null;
  const plan = asList(await db.PatientCover.filter(own, { sort: "created_date", limit: 1 }))[0] || {};
  return {
    payer: patient.hmo_name || "Your cover",
    kind: patient.payer_type,
    member: patient.hmo_member_number || "",
    plan: plan.plan_name || "",
    from: plan.valid_from || "",
    to: plan.valid_to || "",
    ended: !!plan.valid_to && plan.valid_to < today(),
    remaining_kobo: plan.limit_shared ? plan.remaining_kobo : null,
    remaining_on: plan.remaining_on || "",
  };
}

export const getBills = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openBills(context, data.patientId);
    const { db, person, own, portal } = opened;
    const [{ raw, view }, cover, choices, place, accounts] = await Promise.all([
      readAccount(opened),
      coverOf(db, own),
      paymentChoices(db, person.tenant_id),
      facility(db, person.tenant_id),
      db.VirtualAccount.filter(own, { sort: "created_date", limit: 1 }),
    ]);
    const account = shapeAccount(person, raw, view);
    const mine = choices.own_accounts ? asList(accounts)[0] : null;
    await auditPortal(portal, person, { action: "read", resourceType: "PatientAccount", detail: `Opened bills (${account.bills.length})` });
    return {
      ...account,
      bills: account.bills.slice(0, 60),
      receipts: account.receipts.slice(0, 60),
      cover,
      phone: place.phone,
      providers: choices.providers,
      own_account: mine ? { number: mine.account_number, name: mine.account_name, bank: mine.bank_name } : null,
      may_have_account: choices.own_accounts,
    };
  });

export const downloadBill = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, billId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openBills(context, data.patientId, { live: true });
    requireFresh(opened.portal);
    const { raw, view } = await readAccount(opened);
    const bill = shapeAccount(opened.person, raw, view).bills.find((b) => b.id === data.billId);
    if (!bill) throw notFound("Bill");
    const pdf = await billPdf({ facility: await facility(opened.db, opened.person.tenant_id), bill, patient: opened.person, mark: patientMark(opened.person.name) });
    await auditPortal(opened.portal, opened.person, { action: "export", resourceType: "Invoice", resourceId: bill.invoice_ids[0] || "", detail: `Downloaded bill ${bill.numbers.join(", ")}` });
    return { name: `bill-${bill.numbers[0] || bill.at.slice(0, 10)}.pdf`, pdf };
  });

export const downloadReceipt = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, receiptId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openBills(context, data.patientId, { live: true });
    requireFresh(opened.portal);
    const { raw, view } = await readAccount(opened);
    const receipt = shapeAccount(opened.person, raw, view).receipts.find((r) => r.id === data.receiptId);
    if (!receipt) throw notFound("Receipt");
    const pdf = await receiptPdf({ facility: await facility(opened.db, opened.person.tenant_id), receipt, patient: opened.person, mark: patientMark(opened.person.name) });
    await auditPortal(opened.portal, opened.person, { action: "export", resourceType: "Payment", resourceId: receipt.id, detail: `Downloaded receipt ${receipt.number}` });
    return { name: `receipt-${receipt.number}.pdf`, pdf };
  });

export const downloadStatement = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, from: day, to: day }))
  .handler(async ({ data, context }) => {
    if (data.from > data.to) throw new AccessError("The first date must be before the last date.", "REFUSED", 400);
    const opened = await openBills(context, data.patientId, { live: true });
    requireFresh(opened.portal);
    const { raw, view } = await readAccount(opened);
    const statement = buildStatement({ ...raw, from: data.from, to: data.to, label: statementLabel(billPrivacy(opened.person, raw, view)) });
    const pdf = await statementPdf({ facility: await facility(opened.db, opened.person.tenant_id), statement, from: data.from, to: data.to, patient: opened.person, mark: patientMark(opened.person.name) });
    await auditPortal(opened.portal, opened.person, { action: "export", resourceType: "PatientAccount", detail: `Downloaded statement ${data.from} to ${data.to}` });
    return { name: `statement-${data.from}-to-${data.to}.pdf`, pdf };
  });
