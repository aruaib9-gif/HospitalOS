import "server-only";
// The cashier's desk: till sessions, receipts, transfers and refunds.
//
// Money in is a receipt with a sequential number per branch. A refund is never
// executed by the person who asked for it: it is requested, approved by a
// finance manager, then paid at the desk.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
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
  depositBalanceOf,
  getPatientAccount,
  lagosDay,
  nextReceiptNumber,
} from "@/server/hospital/charges";

import { refreshInvoice } from "@/server/hospital/account";
import { looksLikeCard } from "@/lib/hospital/accountCore";
import { flowChanged } from "@/server/hospital/flow";

const MAX_KOBO = 100_000_000_000;
const amountKobo = z.number().int().min(1).max(MAX_KOBO);

async function patientsById(db, tenantId, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return {};
  const rows = asList(
    await db.Patient.filter({ tenant_id: tenantId, id: { $in: unique } }, { limit: 200 }),
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

const nameOf = (p) => (p ? [p.given_name, p.family_name].filter(Boolean).join(" ") : "Unknown patient");

async function openTillFor(db, tenantId, staff) {
  const rows = asList(
    await db.TillSession.filter(
      { tenant_id: tenantId, cashier_id: staff.user_id, status: "open" },
      { sort: "-opened_at", limit: 1 },
    ),
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------

export const getCashierConsole = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { module: "billing" });

    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const [payments, transfers, links, till, tills] = await Promise.all([
      db.Payment.filter(scope, { sort: "-received_at", limit: 200 }),
      db.Payment.filter(
        { ...scope, funding: "transfer", status: "pending" },
        { sort: "-received_at", limit: 40 },
      ),
      db.GatewayPayment.filter(
        // A patient's checkout shows here only once they say they have paid.
        { tenant_id: staff.tenant_id, status: "pending", $or: [{ source: { $ne: "portal" } }, { returned_at: { $gt: "" } }] },
        { sort: "-received_at", limit: 20 },
      ),
      openTillFor(db, staff.tenant_id, staff),
      db.TillSession.filter(scope, { sort: "-opened_at", limit: 6 }),
    ]);

    const rows = asList(payments);
    const today = lagosDay();
    const todays = rows.filter((p) => lagosDay(p.received_at) === today);
    const patients = await patientsById(db, staff.tenant_id, [
      ...todays.map((p) => p.patient_id),
      ...asList(transfers).map((p) => p.patient_id),
    ]);

    const sumBy = (list, predicate) =>
      list.filter(predicate).reduce((sum, p) => sum + (Number(p.amount_kobo) || 0), 0);

    const settled = todays.filter((p) => p.type === "settlement" && p.status !== "pending");
    const refunds = todays.filter((p) => p.type === "refund");

    return {
      till,
      till_policy: {
        variance_tolerance_kobo: Number(tenant?.till_variance_tolerance_kobo) || 0,
      },
      today: {
        date: today,
        cash_kobo: sumBy(settled, (p) => p.funding === "cash"),
        pos_kobo: sumBy(settled, (p) => p.funding === "pos"),
        transfer_kobo: sumBy(settled, (p) => p.funding === "transfer"),
        link_kobo: sumBy(settled, (p) => p.funding === "payment_link"),
        deposits_kobo: sumBy(todays, (p) => p.type === "deposit"),
        refunds_kobo: sumBy(refunds, () => true),
        receipt_count: todays.filter((p) => p.type !== "refund").length,
        collected_kobo:
          sumBy(settled, () => true) + sumBy(todays, (p) => p.type === "deposit") - sumBy(refunds, () => true),
      },
      recent: todays
        .slice(0, 20)
        .map((p) => ({
          id: p.id,
          receipt_number: p.receipt_number,
          patient_id: p.patient_id,
          patient_name: nameOf(patients[p.patient_id]),
          type: p.type,
          funding: p.funding,
          amount_kobo: p.amount_kobo,
          received_at: p.received_at,
          received_by_name: p.received_by_name,
          invoice_id: p.invoice_id,
        })),
      transfers: asList(transfers).map((p) => ({
        ...p,
        patient_name: nameOf(patients[p.patient_id]),
      })),
      links: asList(links),
      tills: asList(tills).map((t) => ({
        ...t,
        needs_sign_off: t.status === "closed" && !t.supervisor_signed_at,
      })),
    };
  });

export const getPatientAccountView = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "billing" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    const account = await getPatientAccount(db, staff, patient);
    const openRefunds = asList(
      await db.Refund.filter(
        { tenant_id: staff.tenant_id, patient_id: patient.id, status: { $in: ["requested", "approved"] } },
        { limit: 20 },
      ),
    );
    await writeAudit(db, staff, {
      action: "read",
      resourceType: "PatientAccount",
      resourceId: patient.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "billing",
      detail: "Opened the patient account statement",
    });
    return { ...account, refunds: openRefunds };
  });

// ---------------------------------------------------------------------------
// Till
// ---------------------------------------------------------------------------

export const openTill = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ floatKobo: z.number().int().min(0).max(MAX_KOBO) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "till.open" });
    const existing = await openTillFor(db, staff.tenant_id, staff);
    if (existing) throw new AccessError("Your till is already open. Close it first.", "TILL_OPEN", 409);

    const till = await db.TillSession.create({
      tenant_id: staff.tenant_id,
      branch_id: staff.branch_id || (staff.branchIds ? staff.branchIds[0] : ""),
      cashier_id: staff.user_id,
      cashier_name: staff.full_name,
      opened_at: new Date().toISOString(),
      opening_float_kobo: data.floatKobo,
      status: "open",
      expected_cash_kobo: 0,
      counted_cash_kobo: 0,
      variance_kobo: 0,
      receipt_count: 0,
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "TillSession",
      resourceId: till.id,
      purpose: "cashier till",
      detail: `Till opened with a float of ${(data.floatKobo / 100).toFixed(2)} NGN`,
    });
    return till;
  });

export const closeTill = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      countedCashKobo: z.number().int().min(0).max(MAX_KOBO),
      notes: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff, tenant } = await authorize(db, context.user, { action: "till.close" });
    const till = await openTillFor(db, staff.tenant_id, staff);
    if (!till) throw new AccessError("You have no open till.", "NO_TILL", 400);

    const payments = asList(
      await db.Payment.filter(
        { tenant_id: staff.tenant_id, till_session_id: till.id },
        { limit: 400 },
      ),
    );
    const cashIn = payments
      .filter((p) => p.funding === "cash" && p.type !== "refund")
      .reduce((sum, p) => sum + (Number(p.amount_kobo) || 0), 0);
    const cashOut = payments
      .filter((p) => p.funding === "cash" && p.type === "refund")
      .reduce((sum, p) => sum + (Number(p.amount_kobo) || 0), 0);
    const expected = Number(till.opening_float_kobo) + cashIn - cashOut;
    const variance = data.countedCashKobo - expected;
    const tolerance = Number(tenant?.till_variance_tolerance_kobo) || 0;

    const closed = await db.TillSession.update(till.id, {
      status: "closed",
      closed_at: new Date().toISOString(),
      expected_cash_kobo: expected,
      counted_cash_kobo: data.countedCashKobo,
      variance_kobo: variance,
      receipt_count: payments.filter((p) => p.type !== "refund").length,
      notes: data.notes || "",
      supervisor_signed_at:
        Math.abs(variance) <= tolerance ? new Date().toISOString() : "",
      supervisor_name: Math.abs(variance) <= tolerance ? "Within tolerance" : "",
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "TillSession",
      resourceId: till.id,
      purpose: "till close",
      detail: `Till closed. Expected ${(expected / 100).toFixed(2)}, counted ${(data.countedCashKobo / 100).toFixed(2)}, variance ${(variance / 100).toFixed(2)} NGN${
        Math.abs(variance) > tolerance ? " — awaiting supervisor sign-off" : ""
      }`,
    });
    return closed;
  });

export const signOffTill = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ tillId: z.string().min(1), note: z.string().max(200).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "till.supervise" });
    const till = await db.TillSession.get(data.tillId).catch(() => null);
    if (!till) throw new AccessError("Till not found.", "NOT_FOUND", 404);
    if (till.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "TillSession", data.tillId);
    if (till.status !== "closed") throw new AccessError("Close the till first.", "BAD_STATE", 400);
    if (till.cashier_id === staff.user_id) {
      throw new AccessError(
        "A till variance must be signed off by someone other than the cashier.",
        "SEGREGATION",
      );
    }

    const signed = await db.TillSession.update(till.id, {
      supervisor_id: staff.user_id,
      supervisor_name: staff.full_name,
      supervisor_signed_at: new Date().toISOString(),
      notes: [till.notes, data.note].filter(Boolean).join(" · "),
    });

    await writeAudit(db, staff, {
      action: "approve",
      resourceType: "TillSession",
      resourceId: till.id,
      purpose: "till variance",
      detail: `Signed off a variance of ${((Number(till.variance_kobo) || 0) / 100).toFixed(2)} NGN`,
    });
    return signed;
  });

// ---------------------------------------------------------------------------
// Transfers: logged at the desk, matched by reference, then allocated
// ---------------------------------------------------------------------------

export const logTransfer = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      patientId: z.string().min(1),
      amountKobo,
      reference: z.string().min(3).max(60).refine((t) => !looksLikeCard(t), "That looks like a card number. Never write card numbers here."),
      note: z.string().max(200).refine((t) => !looksLikeCard(t), "That looks like a card number. Never write card numbers here.").optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });
    const { patient } = await loadPatient(db, staff, data.patientId);
    const branchId = staff.branch_id || (staff.branchIds ? staff.branchIds[0] : "");
    const till = await openTillFor(db, staff.tenant_id, staff);

    const payment = await db.Payment.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      patient_id: patient.id,
      invoice_id: "",
      receipt_number: await nextReceiptNumber(db, staff.tenant_id, branchId, "RCP"),
      type: "settlement",
      funding: "transfer",
      amount_kobo: data.amountKobo,
      currency: "NGN",
      reference: data.reference.trim(),
      note: data.note || "",
      received_by_id: staff.user_id,
      received_by_name: staff.full_name,
      received_at: new Date().toISOString(),
      till_session_id: till?.id || "",
      status: "pending",
      verification_note: "Logged at the desk — awaiting reconciliation",
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Payment",
      resourceId: payment.id,
      patientId: patient.id,
      patientMrn: patient.mrn || "",
      purpose: "transfer reconciliation",
      detail: `${(data.amountKobo / 100).toFixed(2)} NGN transfer logged, ref ${payment.reference}`,
    });
    return payment;
  });

export const matchTransfer = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ paymentId: z.string().min(1), invoiceId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });

    const payment = await db.Payment.get(data.paymentId).catch(() => null);
    if (!payment || payment.tenant_id !== staff.tenant_id) {
      throw new AccessError("Transfer not found.", "NOT_FOUND", 404);
    }
    if (payment.status !== "pending") throw new AccessError("That transfer is already reconciled.", "BAD_STATE", 400);

    const invoice = await db.Invoice.get(data.invoiceId).catch(() => null);
    if (!invoice || invoice.tenant_id !== staff.tenant_id) {
      throw new AccessError("Invoice not found.", "NOT_FOUND", 404);
    }
    if (invoice.patient_id !== payment.patient_id) {
      throw new AccessError("That invoice belongs to a different patient.", "MISMATCH", 400);
    }
    if (["paid", "void"].includes(invoice.status)) {
      throw new AccessError("That invoice cannot take a payment.", "BAD_STATE", 400);
    }

    const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
    if (Number(payment.amount_kobo) > balance) {
      throw new AccessError(
        `The transfer is more than the outstanding balance of ${(balance / 100).toFixed(2)} NGN.`,
        "OVERPAYMENT",
        400,
      );
    }

    const paid = Number(invoice.paid_kobo) + Number(payment.amount_kobo);
    const updated = await db.Invoice.update(invoice.id, {
      paid_kobo: paid,
      balance_kobo: Math.max(0, Number(invoice.total_kobo) - paid),
      status: paid >= Number(invoice.total_kobo) ? "paid" : "part_paid",
    });
    const verified = await db.Payment.update(payment.id, {
      invoice_id: invoice.id,
      status: "verified",
      verification_note: `Matched to ${invoice.invoice_number} by ${staff.full_name}`,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Payment",
      resourceId: payment.id,
      patientId: payment.patient_id,
      purpose: "transfer reconciliation",
      detail: `Transfer ${payment.reference} matched to ${invoice.invoice_number}`,
    });
    await flowChanged(db, staff.tenant_id, payment.patient_id);
    return { payment: verified, invoice: updated };
  });

export const rejectTransfer = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ paymentId: z.string().min(1), note: z.string().min(5).max(200) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "billing.write" });
    const payment = await db.Payment.get(data.paymentId).catch(() => null);
    if (!payment || payment.tenant_id !== staff.tenant_id) {
      throw new AccessError("Transfer not found.", "NOT_FOUND", 404);
    }
    const updated = await db.Payment.update(payment.id, {
      status: "rejected",
      verification_note: data.note,
    });
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Payment",
      resourceId: payment.id,
      patientId: payment.patient_id,
      purpose: "transfer reconciliation",
      detail: `Transfer ${payment.reference} rejected. ${data.note}`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Payment links: only the gateway's verified webhook settles the invoice
// ---------------------------------------------------------------------------

export const createPaymentLink = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ invoiceId: z.string().min(1), amountKobo }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });
    const invoice = await db.Invoice.get(data.invoiceId).catch(() => null);
    if (!invoice || invoice.tenant_id !== staff.tenant_id) {
      throw new AccessError("Invoice not found.", "NOT_FOUND", 404);
    }
    const balance = Math.max(0, Number(invoice.total_kobo) - Number(invoice.paid_kobo));
    if (data.amountKobo > balance) {
      throw new AccessError("A link cannot ask for more than the balance.", "OVERPAYMENT", 400);
    }

    const reference = `PL-${Date.now().toString(36).toUpperCase()}${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const link = await db.GatewayPayment.create({
      tenant_id: staff.tenant_id,
      branch_id: invoice.branch_id || "",
      patient_id: invoice.patient_id,
      invoice_id: invoice.id,
      provider: "flutterwave",
      reference,
      amount_kobo: data.amountKobo,
      status: "pending",
      received_at: new Date().toISOString(),
      note: `Payment link for ${invoice.invoice_number}`,
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "GatewayPayment",
      resourceId: link.id,
      patientId: invoice.patient_id,
      purpose: "payment link",
      detail: `Link ${reference} created for ${invoice.invoice_number}`,
    });
    return link;
  });

export const cancelPaymentLink = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ linkId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });
    const link = await db.GatewayPayment.get(data.linkId).catch(() => null);
    if (!link || link.tenant_id !== staff.tenant_id) {
      throw new AccessError("Payment link not found.", "NOT_FOUND", 404);
    }
    if (link.status !== "pending") throw new AccessError("That link is already settled.", "BAD_STATE", 400);
    return db.GatewayPayment.update(link.id, {
      status: "rejected",
      note: "Cancelled at the desk",
    });
  });

// ---------------------------------------------------------------------------
// Refunds: request -> approve (someone else) -> pay
// ---------------------------------------------------------------------------

export const requestRefund = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      paymentId: z.string().min(1),
      amountKobo,
      reason: z.string().min(5).max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.refund" });

    const payment = await db.Payment.get(data.paymentId).catch(() => null);
    if (!payment) throw new AccessError("Payment not found.", "NOT_FOUND", 404);
    if (payment.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "Payment", data.paymentId);
    }
    if (payment.type === "refund") {
      throw new AccessError("A reversal cannot itself be reversed.", "BAD_STATE", 400);
    }
    if (data.amountKobo > Number(payment.amount_kobo)) {
      throw new AccessError("A refund cannot exceed the original payment.", "OVER_REFUND", 400);
    }

    const existing = asList(
      await db.Refund.filter(
        { tenant_id: staff.tenant_id, payment_id: payment.id, status: { $in: ["requested", "approved", "paid"] } },
        { limit: 1 },
      ),
    );
    if (existing.length) {
      throw new AccessError("A refund for this payment is already open or paid.", "DUPLICATE", 409);
    }

    const refund = await db.Refund.create({
      tenant_id: staff.tenant_id,
      branch_id: payment.branch_id || "",
      patient_id: payment.patient_id,
      payment_id: payment.id,
      invoice_id: payment.invoice_id || "",
      receipt_number: payment.receipt_number || "",
      amount_kobo: data.amountKobo,
      method: ["cash", "pos", "transfer", "deposit"].includes(payment.funding)
        ? payment.funding
        : "cash",
      reason: data.reason,
      status: "requested",
      requested_by_id: staff.user_id,
      requested_by_name: staff.full_name,
      requested_at: new Date().toISOString(),
    });

    await writeAudit(db, staff, {
      action: "create",
      resourceType: "Refund",
      resourceId: refund.id,
      patientId: payment.patient_id,
      purpose: "refund request",
      detail: `Refund of ${(data.amountKobo / 100).toFixed(2)} NGN requested against ${payment.receipt_number}. Reason: ${data.reason}`,
    });
    return refund;
  });

export const decideRefund = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      refundId: z.string().min(1),
      approve: z.boolean(),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "refund.approve" });
    const refund = await db.Refund.get(data.refundId).catch(() => null);
    if (!refund || refund.tenant_id !== staff.tenant_id) {
      throw new AccessError("Refund not found.", "NOT_FOUND", 404);
    }
    if (refund.status !== "requested") {
      throw new AccessError("That refund has already been decided.", "BAD_STATE", 400);
    }
    if (refund.requested_by_id === staff.user_id) {
      throw new AccessError(
        "A refund must be approved by someone other than the person who requested it.",
        "SEGREGATION",
      );
    }

    const decided = await db.Refund.update(refund.id, {
      status: data.approve ? "approved" : "rejected",
      decided_by_id: staff.user_id,
      decided_by_name: staff.full_name,
      decided_at: new Date().toISOString(),
      decision_note: data.note || "",
    });

    await writeAudit(db, staff, {
      action: data.approve ? "approve" : "update",
      resourceType: "Refund",
      resourceId: refund.id,
      patientId: refund.patient_id,
      purpose: "refund decision",
      detail: `${data.approve ? "Approved" : "Rejected"} a refund of ${(Number(refund.amount_kobo) / 100).toFixed(2)} NGN`,
    });
    return decided;
  });

export const payRefund = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ refundId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "payment.record" });
    const refund = await db.Refund.get(data.refundId).catch(() => null);
    if (!refund || refund.tenant_id !== staff.tenant_id) {
      throw new AccessError("Refund not found.", "NOT_FOUND", 404);
    }
    if (refund.status !== "approved") {
      throw new AccessError("Only an approved refund can be paid out.", "BAD_STATE", 400);
    }
    const original = await db.Payment.get(refund.payment_id);
    if (original.type === "deposit" && (await depositBalanceOf(db, staff.tenant_id, refund.patient_id)) < Number(refund.amount_kobo)) {
      throw new AccessError("This deposit has already been used. There is not enough left on the account to pay it back.", "INSUFFICIENT_DEPOSIT", 400);
    }

    const branchId = refund.branch_id || staff.branch_id || "";
    const till = await openTillFor(db, staff.tenant_id, staff);
    const payment = await db.Payment.create({
      tenant_id: staff.tenant_id,
      branch_id: branchId,
      patient_id: refund.patient_id,
      invoice_id: refund.invoice_id || "",
      receipt_number: await nextReceiptNumber(db, staff.tenant_id, branchId, "REF"),
      type: "refund",
      funding: refund.method || "cash",
      amount_kobo: Number(refund.amount_kobo),
      currency: "NGN",
      reference: refund.receipt_number || "",
      note: refund.reason,
      received_by_id: staff.user_id,
      received_by_name: staff.full_name,
      received_at: new Date().toISOString(),
      reversal_of: refund.payment_id,
      till_session_id: till?.id || "",
      status: "verified",
    });

    if (refund.invoice_id) await refreshInvoice(db, refund.invoice_id);

    const paidRefund = await db.Refund.update(refund.id, {
      status: "paid",
      paid_at: new Date().toISOString(),
      paid_by_id: staff.user_id,
      paid_by_name: staff.full_name,
      till_session_id: till?.id || "",
      payment_refund_id: payment.id,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "Refund",
      resourceId: refund.id,
      patientId: refund.patient_id,
      purpose: "refund payment",
      detail: `${(Number(refund.amount_kobo) / 100).toFixed(2)} NGN refunded by ${refund.method} (${payment.receipt_number})`,
    });

    return {
      refund: paidRefund,
      payment,
      deposit_balance_kobo: await depositBalanceOf(db, staff.tenant_id, refund.patient_id),
    };
  });