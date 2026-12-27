// Webhook for payment links sent through another gateway, in a plain shape:
// event_id, reference, amount_kobo, status. Signed with HMAC-SHA256 over the
// raw body. Recording the money is shared with the other gateways.

import { getDb } from "@/server/db/store";
import { failCharge, settleCharge } from "@/server/hospital/settle";

const PAID = ["successful", "success", "verified", "paid"];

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

  if (!PAID.includes(String(payload.status || "").toLowerCase())) {
    await failCharge(db, { reference });
    return json({ received: true, status: "rejected" });
  }
  const result = await settleCharge(db, { reference, event_id: eventId, amount_kobo: Math.round(Number(payload.amount_kobo) || 0), currency: payload.currency || "NGN" });
  return json({ received: true, status: result.status, receipt: result.receipt }, result.status === "busy" ? 409 : 200);
}
