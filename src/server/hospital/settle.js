import "server-only";
// The only place an online payment becomes a receipt. It is called by the
// signed gateway webhooks and by nothing else.
//
// Every step can be repeated: a second delivery, or a retry after a crash half
// way, ends with the same one receipt.
import { after } from "next/server";
import { asList, writeAudit } from "@/server/hospital/access";
import { allocate, isOpen } from "@/lib/hospital/accountCore";
import { nextReceiptNumber, refreshInvoice } from "@/server/hospital/account";
import { flowChanged } from "@/server/hospital/flow";
import { raiseInstalment } from "@/server/hospital/packageRules";
import { confirmPaidHolds } from "@/server/portal/holds";
import { sendToPatient } from "@/server/portal/message";

const STUCK_MS = 60_000;
const nowIso = () => new Date().toISOString();
const changed = (result) => Number(result?.updated ?? result?.modified_count ?? 0) > 0;
const byReference = async (db, reference) => asList(await db.GatewayPayment.filter({ reference }, { sort: "created_date", limit: 1 }))[0];

// Money sent straight to a patient's own account number was never "started"
// here, so its row is made now. If two deliveries race, the earliest stays.
async function openTransfer(db, charge) {
  const account = asList(await db.VirtualAccount.filter({ provider: charge.provider, customer_code: charge.customer_code }, { sort: "created_date", limit: 1 }))[0];
  if (!account) return null;
  const mine = await db.GatewayPayment.create({ tenant_id: account.tenant_id, patient_id: account.patient_id, provider: charge.provider, reference: charge.reference, source: "account", kind: "transfer", method: "bank_transfer", amount_kobo: charge.amount_kobo, status: "pending", received_at: nowIso(), note: "Sent to the patient's own account number" });
  const first = await byReference(db, charge.reference);
  if (first.id !== mine.id) await db.GatewayPayment.delete(mine.id);
  return first;
}

async function claim(db, row, charge) {
  const mark = { status: "processing", claimed_at: nowIso(), event_id: charge.event_id, received_kobo: charge.amount_kobo };
  // The gateway has the money, so an attempt we had given up on still counts.
  if (changed(await db.GatewayPayment.updateMany({ id: row.id, status: { $in: ["pending", "rejected", "cancelled"] } }, { $set: mark }))) return "mine";
  const now = await db.GatewayPayment.get(row.id);
  if (now.status === "verified") return "duplicate";
  if (Date.now() - Date.parse(now.claimed_at) < STUCK_MS) return "busy";
  return changed(await db.GatewayPayment.updateMany({ id: row.id, status: "processing", claimed_at: now.claimed_at }, { $set: { claimed_at: nowIso() } })) ? "mine" : "busy";
}

async function billsFor(db, row) {
  if (row.instalment_id) return [await raiseInstalment(db, row.instalment_id, "Paid online")];
  if (row.kind === "deposit") return [];
  const own = { tenant_id: row.tenant_id, patient_id: row.patient_id, status: { $in: ["open", "part_paid"] } };
  if (row.kind === "transfer") return asList(await db.Invoice.filter(own, { sort: "issued_at", limit: 200 }));
  const ids = row.invoice_ids?.length ? row.invoice_ids : [row.invoice_id];
  const found = asList(await db.Invoice.filter({ ...own, id: { $in: ids } }, { limit: 200 }));
  return ids.map((id) => found.find((i) => i.id === id)).filter(Boolean);
}

// Decided once and stored before any receipt is written.
async function planFor(db, row) {
  if (row.plan?.length) return row;
  const bills = (await billsFor(db, row)).filter(isOpen);
  const patient = await db.Patient.get(row.patient_id);
  const branchId = bills[0]?.branch_id || row.branch_id || patient.branch_id || "";
  return db.GatewayPayment.update(row.id, {
    plan: allocate(row.received_kobo, bills),
    branch_id: branchId,
    receipt_number: await nextReceiptNumber(db, row.tenant_id, branchId),
  });
}

async function writeReceipt(db, planned) {
  const written = asList(await db.Payment.filter({ gateway_id: planned.id }, { limit: 200 }));
  const payments = [];
  for (const [index, part] of planned.plan.entries()) {
    const before = written.find((p) => p.gateway_line === index);
    payments.push(
      before ||
        (await db.Payment.create({
          tenant_id: planned.tenant_id,
          branch_id: planned.branch_id,
          patient_id: planned.patient_id,
          invoice_id: part.invoice_id,
          receipt_number: planned.receipt_number,
          type: part.invoice_id ? "settlement" : "deposit",
          funding: "payment_link",
          amount_kobo: part.amount_kobo,
          currency: "NGN",
          reference: planned.reference,
          note: `Confirmed by ${planned.provider}`,
          payer_id: planned.payer_id || "",
          payer_name: planned.payer_name || "",
          received_by_id: "",
          received_by_name: `${planned.provider} (verified)`,
          received_at: nowIso(),
          status: "verified",
          gateway_id: planned.id,
          gateway_line: index,
          gateway_event_id: planned.event_id,
        })),
    );
    if (part.invoice_id) await refreshInvoice(db, part.invoice_id);
  }
  return payments;
}

/**
 * charge: { provider, reference, event_id, amount_kobo, currency, customer_code? }
 * Returns { status }. "busy" means another delivery is still working on it:
 * the caller must answer with an error so that the gateway tries again.
 */
export async function settleCharge(db, charge) {
  const row = (await byReference(db, charge.reference)) || (charge.customer_code ? await openTransfer(db, charge) : null);
  if (!row || (charge.provider && row.provider !== charge.provider)) return { status: "unknown" };
  if (charge.currency !== "NGN" || !(charge.amount_kobo > 0)) {
    await db.GatewayPayment.update(row.id, { note: `Not recorded: ${charge.amount_kobo} ${charge.currency || "no currency"}. Check with the gateway.` });
    return { status: "wrong_currency" };
  }

  const claimed = await claim(db, row, charge);
  if (claimed !== "mine") return { status: claimed };

  const planned = await planFor(db, await db.GatewayPayment.get(row.id));
  const payments = await writeReceipt(db, planned);
  await flowChanged(db, planned.tenant_id, planned.patient_id);
  const expected = charge.amount_kobo === Number(planned.amount_kobo);
  await db.GatewayPayment.update(planned.id, { status: "verified", processed_at: nowIso(), payment_id: payments[0].id, note: `Receipt ${planned.receipt_number}${expected ? "" : `. Asked for ${planned.amount_kobo} kobo, received ${charge.amount_kobo}`}` });
  await writeAudit(
    db,
    { tenant_id: planned.tenant_id, branch_id: planned.branch_id, full_name: planned.provider, staff_role: "payment_provider" },
    { action: "create", resourceType: "Payment", resourceId: payments[0].id, patientId: planned.patient_id, purpose: "online payment", detail: `${(charge.amount_kobo / 100).toFixed(2)} NGN confirmed, receipt ${planned.receipt_number}, ref ${planned.reference}${planned.payer_name ? `, paid by ${planned.payer_name}` : ""}` },
  );

  after(
    (async () => {
      if (planned.plan.some((part) => !part.invoice_id)) await confirmPaidHolds(db, { tenant_id: planned.tenant_id, patient_id: planned.patient_id });
      await sendToPatient(db, { tenant_id: planned.tenant_id, patient_id: planned.patient_id, booked_by_id: planned.payer_id }, { category: "service", kind: "payment_received", text: "We have received a payment. Open Bills to see the receipt." });
    })().catch((error) => console.error("after-payment message not sent", error)),
  );
  return { status: "verified", receipt: planned.receipt_number };
}

export async function failCharge(db, { provider, reference }) {
  await db.GatewayPayment.updateMany({ reference, status: "pending", ...(provider ? { provider } : {}) }, { $set: { status: "rejected", processed_at: nowIso(), note: "The gateway said the payment failed" } });
}
