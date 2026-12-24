import "server-only";
import { appOrigin } from "@/server/mail";
import { getMongoDb } from "@/server/db/mongo";

// Request guards shared by the API routes.

export class TooManyRequestsError extends Error {
  constructor(retryAfterSeconds) {
    super("Too many attempts. Wait a moment and try again.");
    this.status = 429;
    this.code = "RATE_LIMITED";
    this.retryAfter = retryAfterSeconds;
  }
}

export class ForbiddenOriginError extends Error {
  constructor() {
    super("Cross-site request refused.");
    this.status = 403;
    this.code = "BAD_ORIGIN";
  }
}

// The client's IP as reported by the proxy in front of the app (set TRUST_PROXY=false if the app is
// exposed directly, so a client cannot pick its own address with a forged header).
export function clientIp(request) {
  const h = request?.headers;
  if (!h) return "unknown";
  if (process.env.TRUST_PROXY !== "false") {
    const forwarded = (h.get("x-forwarded-for") || "").split(",")[0].trim();
    if (forwarded) return forwarded;
    const real = h.get("x-real-ip") || h.get("cf-connecting-ip");
    if (real) return real.trim();
  }
  return "unknown";
}

// Fixed-window counter in MongoDB, so the limit holds across every app instance.
// The RateLimit collection carries a TTL index on `expire_at` (created at boot), which clears old windows.
export async function rateLimit(key, { limit, windowSeconds }) {
  const windowMs = windowSeconds * 1000;
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const id = `${key}:${windowStart}`;
  const db = await getMongoDb();
  const doc = await db.collection("RateLimit").findOneAndUpdate(
    { _id: id },
    { $inc: { count: 1 }, $setOnInsert: { expire_at: new Date(windowStart + windowMs * 2) } },
    { upsert: true, returnDocument: "after" },
  );
  if ((doc?.count || 0) > limit) {
    throw new TooManyRequestsError(Math.ceil((windowStart + windowMs - Date.now()) / 1000));
  }
}

// State-changing browser requests must come from this app's own pages. Browsers always send Origin on
// cross-site POSTs; a request without one (server-to-server, curl) is not a CSRF vector.
export function assertSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenOriginError();
  }
  const allowed = new Set(
    [request.headers.get("x-forwarded-host"), request.headers.get("host")]
      .filter(Boolean)
      .map((h) => h.split(",")[0].trim()),
  );
  if (process.env.APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    try {
      allowed.add(new URL(appOrigin()).host);
    } catch {
      // ignore a malformed APP_URL here; boot checks report it
    }
  }
  if (!allowed.has(originHost)) throw new ForbiddenOriginError();
}
