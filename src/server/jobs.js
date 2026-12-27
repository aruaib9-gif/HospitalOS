import "server-only";
import { after } from "next/server";
import { getMongoDb } from "@/server/db/mongo";
import { getDb } from "@/server/db/store";

// The five-minute portal job (reminders, unpaid holds, waitlist offers). Ordinary traffic starts
// it, so it runs without a paid scheduler whenever anyone is using the app; a scheduler calling
// /api/cron/portal-tick covers quiet hours. Whoever claims the turn runs it: never two at once.

const EVERY_MS = 5 * 60_000;
let lookAgainAt = 0;

async function claimTurn(name) {
  const now = Date.now();
  const jobs = (await getMongoDb()).collection("JobTurn");
  await jobs.updateOne({ _id: name }, { $setOnInsert: { next_at: 0 } }, { upsert: true }).catch((error) => {
    if (error?.code !== 11000) throw error; // Another instance made the row first.
  });
  // A little early, so a scheduler's own five-minute beat is never turned away.
  const won = await jobs.updateOne({ _id: name, next_at: { $lte: now } }, { $set: { next_at: now + EVERY_MS - 20_000 } });
  return won.modifiedCount > 0;
}

export async function runPortalTickIfDue() {
  if (!(await claimTurn("portal-tick"))) return { skipped: true };
  const { runPortalTick } = await import("@/server/portal/portalTick");
  return runPortalTick(getDb());
}

// Called on each API request; does its work after the response has gone.
export function nudgeJobs() {
  if (Date.now() < lookAgainAt) return;
  lookAgainAt = Date.now() + 60_000;
  after(() => runPortalTickIfDue().catch((error) => console.error("portal job failed", error)));
}
