import { getMongoDb } from "@/server/db/mongo";

// GET /api/health -> 200 when the app can reach MongoDB, 503 otherwise. For load balancers and uptime checks.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await getMongoDb();
    await db.command({ ping: 1 });
    return Response.json({ status: "ok" }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
