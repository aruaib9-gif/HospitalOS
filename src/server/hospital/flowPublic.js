import "server-only";
// The two pages that open without signing in. Both are reached only through an
// unguessable token, return a fixed projection, and never a name or MRN.
import { defineAction } from "@/server/action";
import { z } from "zod";
import { asList } from "@/server/hospital/access";
import { patientView } from "@/lib/hospital/flowCore";
import { flowSetting, viewDay, publicCalls, refreshFlow } from "@/server/hospital/flow";

const token = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/);

async function journeyByToken(db, value) {
  const journey = asList(await db.VisitJourney.filter({ link_token: value }, { limit: 1 }))[0];
  return journey && journey.link_expires_at > new Date().toISOString() ? journey : null;
}

export const getTicketPage = defineAction({ method: "GET" })
  .validator(z.object({ token }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const journey = await journeyByToken(db, data.token);
    if (!journey) return { expired: true };
    const [setting, steps, points] = await Promise.all([
      flowSetting(db, journey.tenant_id),
      db.JourneyStep.filter({ tenant_id: journey.tenant_id, journey_id: journey.id }, { sort: "sequence", limit: 60 }),
      db.ServicePoint.filter({ tenant_id: journey.tenant_id, is_active: true }, { limit: 100 }),
    ]);
    return { expired: false, view: patientView({ journey, steps: asList(steps), points: asList(points), setting }) };
  });

export const setSteppedOut = defineAction({ method: "POST" })
  .validator(z.object({ token, out: z.boolean() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const journey = await journeyByToken(db, data.token);
    if (!journey || journey.status !== "active") return { ok: false };
    if (!!journey.stepped_out !== data.out) {
      await db.VisitJourney.update(journey.id, { stepped_out: data.out });
      await refreshFlow(db, journey.tenant_id);
    }
    return { ok: true };
  });

export const getDisplay = defineAction({ method: "GET" })
  .validator(z.object({ token }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const screen = asList(await db.DisplayScreen.filter({ token: data.token }, { limit: 1 }))[0];
    if (!screen) return { missing: true };
    const [day, tenant] = await Promise.all([viewDay(db, screen.tenant_id), db.Tenant.get(screen.tenant_id)]);
    // An empty selection means every room of the screen's branch.
    const rooms = screen.point_ids?.length
      ? screen.point_ids
      : day.points.filter((p) => !screen.branch_id || !p.branch_id || p.branch_id === screen.branch_id).map((p) => p.id);
    return { missing: false, facility: tenant.name, name: screen.name, point_ids: rooms, calls: publicCalls(day) };
  });
