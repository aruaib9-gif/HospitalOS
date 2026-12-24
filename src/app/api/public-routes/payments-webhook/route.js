// Gateway webhook for payment links.
//
// The only thing that marks a linked invoice paid. It verifies an HMAC-SHA256
// signature over the raw body with the shared secret, and is idempotent on the
// gateway's event id: a repeated delivery changes nothing and returns 200.

import { getDb } from "@/server/db/store";

async function nextReceipt(db, tenantId, branchId) {
  const count = await db.Payment.count({ tenant_id: tenantId, branch_id: branchId || "" });
  return `RCP-${String(count + 1).padStart(6, "0")}`;
}

async function validSignature(secret, rawBody, signature) {
  if (!signature) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const hex = [...new Uint8Array(mac)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  if (hex.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i += 1) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

const json = (body, status = 200) => Response.json(body, { status });

export const dynamic = "force-dynamic";

export async function POST(request) {
  const secret = process.env.PAYMENT_LINK_WEBHOOK_SECRET;
  if (!secret) {
    return json({ error: "Webhook secret is not configured." }, 503);
  }

  const raw = await request.text();
  const signature =
    request.headers.get("x-hospitalos-signature") ||
    request.headers.get("x-pay-signature") ||
    "";
  if (!(await validSignature(secret, raw, signature.trim().toLowerCase()))) {
    return json({ error: "Invalid signature." }, 401);
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "Body is not JSON." }, 400);
  }

  const eventId = String(payload.event_id || payload.id || "").trim();
  const reference = String(payload.reference || "").trim();
  if (!eventId || !reference) {
    return json({ error: "event_id and reference are required." }, 400);
  }

  const db = getDb();

  // Idempotency: the same event is accepted once and only once.
  const seen = await db.GatewayPayment.filter(
    { event_id: eventId },
    { limit: 1 },
  );
  if ((seen?.items || seen || []).length) {
    return json({ received: true, status: "duplicate" });
  }

  const links = await db.GatewayPayment.filter(
    { reference, status: "pending" },
    { limit: 1 },
  );
  const link = (links?.items || links || [])[0];
  if (!link) {
    return json({ received: true, status: "no_open_link" });
  }

  const amount = Number(payload.amount_kobo) || 0;
  const succeeded = ["successful", "success", "verified", "paid"].includes(
    String(payload.status || "").toLowerCase(),
  );

  if (!succeeded) {
    await db.GatewayPayment.update(link.id, {
      status: "rejected",
      event_id: eventId,
      processed_at: new Date().toISOString(),
      note: `Gateway reported ${payload.status || "failure"}`,
    });
    return json({ received: true, status: "rejected" });
  }

  if (amount !== Number(link.amount_kobo)) {
    await db.GatewayPayment.update(link.id, {
      status: "rejected",
      event_id: eventId,
      processed_at: new Date().toISOString(),
      note: `Amount mismatch: gateway ${amount}, link ${link.amount_kobo}`,
    });
    return json({ received: true, status: "amount_mismatch" });
  }

  const invoice = await db.Invoice.get(link.invoice_id).catch(() => null);
  if (!invoice || invoice.status === "void") {
    await db.GatewayPayment.update(link.id, {
      status: "rejected",
      event_id: eventId,
      processed_at: new Date().toISOString(),
      note: "Invoice is no longer payable",
    });
    return json({ received: true, status: "invoice_closed" });
  }

  const branchId = invoice.branch_id || link.branch_id || "";
  const receipt = await nextReceipt(db, link.tenant_id, branchId);
  const payment = await db.Payment.create({
    tenant_id: link.tenant_id,
    branch_id: branchId,
    patient_id: invoice.patient_id,
    invoice_id: invoice.id,
    receipt_number: receipt,
    type: "settlement",
    funding: "payment_link",
    amount_kobo: amount,
    currency: "NGN",
    reference,
    note: `Verified by ${link.provider || "gateway"} webhook`,
    received_by_id: "",
    received_by_name: `${link.provider || "Gateway"} (verified)`,
    received_at: new Date().toISOString(),
    status: "verified",
    gateway_event_id: eventId,
  });

  const paid = Math.min(
    Number(invoice.total_kobo),
    Number(invoice.paid_kobo) + amount,
  );
  await db.Invoice.update(invoice.id, {
    paid_kobo: paid,
    balance_kobo: Math.max(0, Number(invoice.total_kobo) - paid),
    status: paid >= Number(invoice.total_kobo) ? "paid" : "part_paid",
  });

  const charges = await db.Charge.filter(
    { tenant_id: link.tenant_id, invoice_id: invoice.id, status: "billed" },
    { limit: 60 },
  );
  for (const charge of (charges?.items || charges || [])) {
    await db.Charge.update(charge.id, { status: "paid" });
  }

  await db.GatewayPayment.update(link.id, {
    status: "verified",
    event_id: eventId,
    payload_digest: raw.length.toString(36),
    processed_at: new Date().toISOString(),
    payment_id: payment.id,
    note: `Receipt ${receipt}`,
  });

  return json({ received: true, status: "verified", receipt });
}
