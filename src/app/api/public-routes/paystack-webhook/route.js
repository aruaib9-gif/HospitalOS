// Paystack webhook. Public by necessity — the provider has no account here —
// so the HMAC signature over the raw body is the only credential that counts.
// Every call is logged, valid or not, and a duplicate delivery is a no-op.

import { getDb } from "@/server/db/store";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const db = getDb();
  const pay = await import("@/server/hospital/payments");

  const raw = await request.text();
  const signature = request.headers.get("x-paystack-signature");
  const valid = await pay.verifySignature(raw, signature);

  if (!valid) {
    await db.PaymentEvent.create({
      provider: "paystack",
      source: "webhook",
      event_type: "unverified",
      reference: "",
      idempotency_key: `paystack:rejected:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      signature_valid: false,
      processed: false,
      outcome: "rejected",
      detail: signature
        ? "Signature did not match the payload."
        : "No signature header was sent.",
      received_at: new Date().toISOString(),
    }).catch(() => {});
    return Response.json(
      { status: false, message: "Invalid signature" },
      { status: 401 },
    );
  }

  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    return Response.json({ status: false, message: "Malformed body" }, { status: 400 });
  }

  if (payload?.event === "charge.success") {
    const result = await pay.activateFromCharge(db, payload.data, { source: "webhook" });
    return Response.json({
      status: true,
      activated: !!result.activated,
      duplicate: !!result.duplicate,
    });
  }

  return Response.json({ status: true, ignored: payload?.event || "unknown" });
}
