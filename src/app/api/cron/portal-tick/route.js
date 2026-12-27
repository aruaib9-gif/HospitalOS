import { cronHandler } from "@/server/cron";
import { runPortalTickIfDue } from "@/server/jobs";

// Every five minutes: appointment reminders, unpaid holds, offers to the waitlist.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = cronHandler(runPortalTickIfDue);
