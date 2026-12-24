import "server-only";
import { appOrigin } from "@/server/mail";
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

export async function initializeTransaction({ email, amountKobo, ref, metadata, callbackUrl }) {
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
      callback_url: `${callbackUrl || APP_URL}/admin/subscription?verify=${encodeURIComponent(ref)}`,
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

/**
 * Turns a verified charge into service. Idempotent on the provider reference:
 * a webhook and a verification for the same charge activate exactly once.
 */
export async function activateFromCharge(db, charge, { source = "webhook" } = {}) {
  const ref = charge?.reference;
  if (!ref) return { activated: false, reason: "no reference" };

  const idempotencyKey = `paystack:charge:${ref}`;
  const seen = asList(
    await db.PaymentEvent.filter({ idempotency_key: idempotencyKey }, { limit: 1 }),
  )[0];
  if (seen) return { activated: false, duplicate: true, outcome: seen.outcome };

  const event = await db.PaymentEvent.create({
    provider: "paystack",
    source,
    event_type: "charge.success",
    reference: ref,
    idempotency_key: idempotencyKey,
    tenant_id: charge?.metadata?.tenant_id || "",
    amount_kobo: Number(charge?.amount) || 0,
    currency: charge?.currency || "NGN",
    signature_valid: true,
    processed: false,
    outcome: "ignored",
    payload: charge,
    received_at: new Date().toISOString(),
  });

  const settle = (patch) =>
    db.PaymentEvent.update(event.id, { ...patch, processed: true });

  try {
    const invoice = asList(
      await db.PlatformInvoice.filter(
        { payment_reference: ref },
        { sort: "-created_date", limit: 1 },
      ),
    )[0];
    if (!invoice) {
      await settle({ outcome: "ignored", detail: "No invoice carries this reference." });
      return { activated: false, reason: "unknown reference" };
    }
    if (invoice.status === "paid") {
      await settle({ outcome: "duplicate", detail: "Invoice was already settled." });
      return { activated: false, duplicate: true };
    }

    const paid = Number(charge?.amount) || 0;
    if (paid !== Number(invoice.total_kobo)) {
      await settle({
        outcome: "error",
        detail: `Amount mismatch: provider ${paid} kobo, invoice ${invoice.total_kobo} kobo.`,
      });
      return { activated: false, reason: "amount mismatch" };
    }
    if ((charge?.currency || "NGN") !== (invoice.currency || "NGN")) {
      await settle({ outcome: "error", detail: `Currency mismatch: ${charge?.currency}.` });
      return { activated: false, reason: "currency mismatch" };
    }

    const tenant = await db.Tenant.get(invoice.tenant_id).catch(() => null);
    if (!tenant) {
      await settle({ outcome: "error", detail: "Facility no longer exists." });
      return { activated: false, reason: "unknown facility" };
    }
    const plan = asList(
      await db.Plan.filter({ key: invoice.plan_key }, { limit: 1 }),
    )[0];

    const now = Date.now();
    const sub = asList(
      await db.Subscription.filter(
        { tenant_id: tenant.id },
        { sort: "-created_date", limit: 1 },
      ),
    )[0];

    // Renewal extends the current period; a fresh start begins now.
    const periodEnd = sub?.current_period_end ? new Date(sub.current_period_end).getTime() : 0;
    const base = Math.max(now, periodEnd);
    const months = Math.max(1, Math.round(invoice.months || 1));
    const end = base + months * 30 * DAY;
    const dunningDays = plan?.dunning_days ?? 3;
    const graceDays = plan?.grace_days ?? 14;

    const patch = {
      plan_key: invoice.plan_key,
      status: "active",
      current_period_start: new Date(base).toISOString(),
      current_period_end: new Date(end).toISOString(),
      dunning_until: new Date(end + dunningDays * DAY).toISOString(),
      grace_until: new Date(end + (dunningDays + graceDays) * DAY).toISOString(),
      trial_until: "",
      price_kobo: Number(invoice.total_kobo) || 0,
      currency: invoice.currency || "NGN",
      provider: "paystack",
      last_payment_reference: ref,
      cancelled_at: "",
      cancel_reason: "",
      updated_by_name: "Verified payment",
      updated_at: new Date().toISOString(),
    };

    const saved = sub
      ? await db.Subscription.update(sub.id, patch)
      : await db.Subscription.create({ tenant_id: tenant.id, ...patch });

    await db.PlatformInvoice.update(invoice.id, {
      status: "paid",
      paid_at: new Date().toISOString(),
    });
    await settle({ outcome: "processed", tenant_id: tenant.id, detail: "Subscription activated." });

    await writeAudit(
      db,
      { staff: { tenant_id: tenant.id, full_name: "Paystack", staff_role: "payment_provider" } },
      {
        action: "approve",
        tenantId: tenant.id,
        resourceType: "Subscription",
        resourceId: saved.id,
        detail: `Payment ${ref} verified for ${formatKobo(invoice.total_kobo)}; ${plan?.name || invoice.plan_key} active until ${new Date(end).toISOString().slice(0, 10)}`,
      },
    );

    return { activated: true, subscription: saved };
  } catch (error) {
    await settle({ outcome: "error", detail: String(error?.message || error) }).catch(() => {});
    throw error;
  }
}