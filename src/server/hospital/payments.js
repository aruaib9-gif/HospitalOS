import "server-only";
import { after } from "next/server";
import { appOrigin, appUrl, sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";
import { forget } from "@/server/hospital/cache";
// Platform payments. Paystack is the rail for Nigerian facilities.
//
// Two independent proofs can activate a subscription, and both are server-side:
// a signed webhook, and a server-to-server verification of a reference. A
// browser saying "payment successful" proves nothing and is never trusted.
//
// Nothing here is simulated: the signature is a real HMAC-SHA512 over the raw
// request body with the account's secret key, and the amount is checked against
// the invoice we raised before a single day of service is granted.

import { writeAudit } from "@/server/hospital/access";

const DAY = 86_400_000;
const API = "https://api.paystack.co";

// The app's public origin (APP_URL), used for payment callback URLs.
export const APP_URL = appOrigin();

const asList = (res) => (Array.isArray(res) ? res : res?.items || []);

export function paystackKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  return key && String(key).trim() ? String(key).trim() : "";
}

export const paystackConfigured = () => !!paystackKey();

export function reference(prefix = "HOS") {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

export const formatKobo = (kobo) =>
  `₦${((Number(kobo) || 0) / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------

export async function initializeTransaction({ email, amountKobo, ref, metadata }) {
  const key = paystackKey();
  if (!key) {
    throw Object.assign(
      new Error(
        "Card payments are not configured yet. The platform operator must add the Paystack secret key before facilities can pay online.",
      ),
      { status: 503 },
    );
  }

  const res = await fetch(`${API}/transaction/initialize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      amount: Math.round(amountKobo),
      currency: "NGN",
      reference: ref,
      callback_url: `${APP_URL}/admin/subscription?verify=${encodeURIComponent(ref)}`,
      metadata,
    }),
  });

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) {
    throw Object.assign(
      new Error(body?.message || "The payment provider refused the request. Try again shortly."),
      { status: 502 },
    );
  }
  return { authorizationUrl: body.data.authorization_url, reference: body.data.reference };
}

export async function verifyTransaction(ref) {
  const key = paystackKey();
  if (!key) throw Object.assign(new Error("Card payments are not configured yet."), { status: 503 });

  const res = await fetch(`${API}/transaction/verify/${encodeURIComponent(ref)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) {
    throw Object.assign(new Error(body?.message || "Could not verify the payment."), { status: 502 });
  }
  return body.data;
}

const toHex = (buffer) =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function verifySignature(rawBody, signature) {
  const key = paystackKey();
  if (!key || !signature) return false;
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(rawBody));
  const expected = toHex(digest);
  const given = String(signature).trim().toLowerCase();
  if (given.length !== expected.length) return false;
  // Constant-time compare: never leak how much of the signature matched.
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Activation — the only place a subscription is granted by money
// ---------------------------------------------------------------------------

const STUCK_MS = 60_000;
const nowIso = () => new Date().toISOString();
const latest = async (entity, query) => asList(await entity.filter(query, { sort: "-created_date", limit: 1 }))[0] || null;
const won = (result) => Number(result?.updated ?? 0) > 0;

// One line in the platform's payment log for each reference.
async function logCharge(db, charge, source, fields) {
  const key = `paystack:charge:${charge.reference}`;
  const row = {
    ...fields,
    provider: "paystack",
    source,
    event_type: "charge.success",
    reference: charge.reference,
    idempotency_key: key,
    amount_kobo: Number(charge.amount) || 0,
    currency: charge.currency || "NGN",
    signature_valid: true,
    processed: fields.outcome !== "error",
    // The rest of the message can hold a reusable card token, so it is not kept.
    payload: { id: charge.id || "", channel: charge.channel || "", paid_at: charge.paid_at || "" },
  };
  const seen = await latest(db.PaymentEvent, { idempotency_key: key });
  if (!seen) await db.PaymentEvent.create({ ...row, received_at: nowIso() });
  else if (seen.outcome !== "processed") await db.PaymentEvent.update(seen.id, row);
}

// The webhook and the payer's return often arrive together. Only the one that
// moves the invoice to "processing" may extend the subscription.
async function claimInvoice(db, invoice) {
  const mark = { status: "processing", claimed_at: nowIso() };
  if (won(await db.PlatformInvoice.updateMany({ id: invoice.id, status: { $in: ["open", "void"] } }, { $set: mark }))) return "mine";
  const now = await db.PlatformInvoice.get(invoice.id);
  if (now.status === "paid") return "duplicate";
  if (Date.now() - Date.parse(now.claimed_at) < STUCK_MS) return "busy";
  return won(await db.PlatformInvoice.updateMany({ id: invoice.id, status: "processing", claimed_at: now.claimed_at }, { $set: mark })) ? "mine" : "busy";
}

/**
 * Turns a verified charge into service. Safe to repeat: a webhook and a
 * verification for the same charge activate once, and a retry after a crash
 * half way finishes the job without adding a second period.
 */
export async function activateFromCharge(db, charge, { source = "webhook" } = {}) {
  const ref = charge?.reference;
  if (!ref) return { activated: false, reason: "no reference" };

  const invoice = await latest(db.PlatformInvoice, { payment_reference: ref });
  const refuse = async (outcome, detail, reason) => {
    await logCharge(db, charge, source, { outcome, detail, tenant_id: invoice?.tenant_id || "" });
    return { activated: false, reason };
  };
  if (!invoice) return refuse("ignored", "No invoice carries this reference.", "unknown reference");
  if (invoice.status === "paid") return { activated: false, duplicate: true };

  const paid = Number(charge.amount) || 0;
  if (paid !== Number(invoice.total_kobo)) return refuse("error", `Amount mismatch: provider ${paid} kobo, invoice ${invoice.total_kobo} kobo.`, "amount mismatch");
  if ((charge.currency || "NGN") !== (invoice.currency || "NGN")) return refuse("error", `Currency mismatch: ${charge.currency}.`, "currency mismatch");
  const tenant = await db.Tenant.get(invoice.tenant_id).catch(() => null);
  if (!tenant) return refuse("error", "Facility no longer exists.", "unknown facility");

  const claimed = await claimInvoice(db, invoice);
  if (claimed !== "mine") return { activated: false, duplicate: claimed === "duplicate", busy: claimed === "busy" };

  try {
    const [plan, sub] = await Promise.all([latest(db.Plan, { key: invoice.plan_key }), latest(db.Subscription, { tenant_id: tenant.id })]);

    // The new period is written on the invoice before it is used, so a retry
    // uses the same dates. A renewal starts when the paid or trial time ends.
    let { service_from: from, service_to: to } = await db.PlatformInvoice.get(invoice.id);
    if (!to) {
      const runsOut = sub?.status === "trialing" ? sub.trial_until : sub?.current_period_end;
      const start = Math.max(Date.now(), Date.parse(runsOut || "") || 0);
      from = new Date(start).toISOString();
      to = new Date(start + Math.max(1, Math.round(invoice.months || 1)) * 30 * DAY).toISOString();
      await db.PlatformInvoice.update(invoice.id, { service_from: from, service_to: to });
    }
    const end = Date.parse(to);
    const dunningDays = plan?.dunning_days ?? 3;
    const graceDays = plan?.grace_days ?? 14;
    const patch = {
      plan_key: invoice.plan_key,
      status: "active",
      current_period_start: from,
      current_period_end: to,
      dunning_until: new Date(end + dunningDays * DAY).toISOString(),
      grace_until: new Date(end + (dunningDays + graceDays) * DAY).toISOString(),
      trial_until: "",
      price_kobo: Number(invoice.price_kobo ?? plan?.price_kobo) || 0,
      currency: invoice.currency || "NGN",
      provider: "paystack",
      last_payment_reference: ref,
      cancelled_at: "",
      cancel_reason: "",
      updated_by_name: "Verified payment",
      updated_at: nowIso(),
    };
    const saved = sub ? await db.Subscription.update(sub.id, patch) : await db.Subscription.create({ tenant_id: tenant.id, ...patch });

    await db.PlatformInvoice.update(invoice.id, { status: "paid", paid_at: nowIso() });
    forget(`plan:${tenant.id}`);
    await logCharge(db, charge, source, { outcome: "processed", tenant_id: tenant.id, detail: "Subscription activated." });
    await writeAudit(
      db,
      { staff: { tenant_id: tenant.id, full_name: "Paystack", staff_role: "payment_provider" } },
      {
        action: "approve",
        tenantId: tenant.id,
        resourceType: "Subscription",
        resourceId: saved.id,
        detail: `Payment ${ref} verified for ${formatKobo(invoice.total_kobo)}; ${plan?.name || invoice.plan_key} active until ${to.slice(0, 10)}`,
      },
    );
    const receiptTo = invoice.payer_email || tenant.contact_email;
    if (receiptTo) after(mailSubscriptionPaid(receiptTo, { facility: tenant.name, invoice, until: to }).catch((error) => console.error("subscription receipt not sent", error?.message)));
    return { activated: true, subscription: saved };
  } catch (error) {
    await logCharge(db, charge, source, { outcome: "error", tenant_id: tenant.id, detail: String(error?.message || error) }).catch(() => {});
    throw error;
  }
}

function mailSubscriptionPaid(to, { facility, invoice, until }) {
  return sendEmail({
    to,
    subject: `Payment received, ${invoice.invoice_number}`,
    ...renderEmail({
      preheader: `${formatKobo(invoice.total_kobo)} received. Thank you.`,
      heading: "We have received your payment",
      paragraphs: [`The HospitalOS subscription for ${facility} is active.`],
      details: [
        ["Invoice", invoice.invoice_number],
        ["For", invoice.description],
        ["VAT", formatKobo(invoice.vat_kobo)],
        ["Total paid", formatKobo(invoice.total_kobo)],
        ["Active until", new Date(until).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" })],
      ],
      button: { label: "See your subscription", url: appUrl("/admin/subscription") },
    }),
  });
}
