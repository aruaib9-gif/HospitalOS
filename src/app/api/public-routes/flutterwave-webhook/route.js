import { getDb } from "@/server/db/store";
import { readFlutterwave, validFlutterwaveHash } from "@/server/hospital/gateway";
import { failCharge, settleCharge } from "@/server/hospital/settle";

// Flutterwave webhook for patient payments. The header proves who is calling;
// the amount and status are then read back from Flutterwave, not from the body.
export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!(await validFlutterwaveHash(request.headers.get("verif-hash")))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const transactionId = body?.data?.id;
  if (body?.event !== "charge.completed" || !transactionId) return Response.json({ received: true, status: "ignored" });
  const db = getDb();
  const charge = await readFlutterwave(transactionId);
  if (!charge.ok) {
    if (charge.failed) await failCharge(db, charge);
    return Response.json({ received: true, status: "not_paid" });
  }
  const result = await settleCharge(db, charge);
  return Response.json({ received: true, status: result.status }, { status: result.status === "busy" ? 409 : 200 });
}
