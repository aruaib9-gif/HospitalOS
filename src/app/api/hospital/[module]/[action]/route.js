import { errorResponse, isAction, runAction } from "@/server/action";
import { nudgeJobs } from "@/server/jobs";
import { modules } from "@/server/registry";
import { assertSameOrigin, clientIp, rateLimit } from "@/server/security";

// POST /api/hospital/<module>/<action>  body: { "data": { ... } }
//
// Serves every action exported by src/server/hospital/ and src/server/portal/. The browser calls
// these through the generated clients in src/lib/hospital/ and src/lib/portal/ (see src/lib/rpc.js).

export const dynamic = "force-dynamic";

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export async function POST(request, { params }) {
  const { module, action } = await params;
  const mod = own(modules, module) ? modules[module] : null;
  const fn = mod && own(mod, action) ? mod[action] : null;
  if (!isAction(fn)) {
    return Response.json({ error: { message: "Not found", code: "NOT_FOUND", status: 404 } }, { status: 404 });
  }

  try {
    assertSameOrigin(request);
    // Per address, and a whole hospital can share one: its queue screens alone ask every few seconds.
    await rateLimit(`api:ip:${clientIp(request)}`, { limit: Number(process.env.API_RATE_LIMIT_PER_MINUTE) || 3000, windowSeconds: 60 });
  } catch (err) {
    return errorResponse(err);
  }

  nudgeJobs();

  let body = {};
  try {
    const text = await request.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return Response.json({ error: { message: "Body must be JSON", code: "BAD_REQUEST", status: 400 } }, { status: 400 });
  }

  try {
    const result = await runAction(fn, { data: body?.data, request });
    return Response.json({ result: result === undefined ? null : result }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
