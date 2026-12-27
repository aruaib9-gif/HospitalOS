import { cronHandler } from "@/server/cron";
import { getDb } from "@/server/db/store";
import { runPortalDaily } from "@/server/portal/portalDaily";

// Every morning. Access itself never waits for this: ages and end dates are checked on every
// request. This tells people about the change and tidies up what has ended.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = cronHandler(() => runPortalDaily(getDb()));
