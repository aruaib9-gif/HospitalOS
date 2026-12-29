// Paystack webhook. Public by necessity — the provider has no account here —
// so the HMAC signature over the raw body is the only credential that counts.
// Every call is logged, valid or not, and a duplicate delivery is a no-op.

import { getDb } from "@/server/db/store";
import { readPaystack } from "@/server/hospital/gateway";
import { failCharge, settleCharge } from "@/server/hospital/settle";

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

  // Paystack allows one webhook address per account, so patient payments
  // and facility subscriptions both arrive here. Patients' come first:
  // their references are our own, and an unknown one falls through.
  if (payload?.event === "charge.failed") {
    await failCharge(db, readPaystack(payload.data));
    return Response.json({ status: true });
  }
  if (payload?.event === "charge.success") {
    const settled = await settleCharge(db, readPaystack(payload.data));
    if (settled.status === "busy") return Response.json({ status: false, message: "Still being recorded" }, { status: 409 });
    if (settled.status !== "unknown") return Response.json({ status: true, payment: settled.status });

    const result = await pay.activateFromCharge(db, payload.data, { source: "webhook" });
    if (result.busy) return Response.json({ status: false, message: "Still being recorded" }, { status: 409 });
    return Response.json({
      status: true,
      activated: !!result.activated,
      duplicate: !!result.duplicate,
    });
  }

  return Response.json({ status: true, ignored: payload?.event || "unknown" });
}
