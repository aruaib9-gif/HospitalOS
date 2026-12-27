import "server-only";
import { timingSafeEqual } from "node:crypto";

// Guards the scheduled jobs under /api/cron. Vercel Cron (or any other scheduler) calls them with
// `Authorization: Bearer <CRON_SECRET>`; without that secret set, nobody can run them.
const authorized = (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") || "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
};

export const cronHandler = (job) => async (request) => {
  if (!authorized(request)) return Response.json({ error: { message: "Unauthorized", status: 401 } }, { status: 401 });
  try {
    return Response.json(await job());
  } catch (error) {
    console.error("scheduled job failed", error);
    return Response.json({ error: { message: "The job failed. See the server log.", status: 500 } }, { status: 500 });
  }
};
