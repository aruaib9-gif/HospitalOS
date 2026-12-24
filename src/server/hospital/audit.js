import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { asList, authorize, writeAudit } from "@/server/hospital/access";

export const listAudit = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(
    z.object({
      actor: z.string().max(80).optional(),
      patientMrn: z.string().max(40).optional(),
      action: z.string().max(40).optional(),
      outcome: z.enum(["success", "denied"]).optional(),
      from: z.string().max(30).optional(),
      to: z.string().max(30).optional(),
      limit: z.number().min(10).max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "audit.read" });

    const filter = { tenant_id: staff.tenant_id };
    if (data?.actor) {
      filter.$or = [
        { actor_id: data.actor },
        { actor_name: { $regex: data.actor.trim(), $options: "i" } },
      ];
    }
    if (data?.action) filter.action = data.action;
    if (data?.outcome) filter.outcome = data.outcome;
    if (data?.patientMrn) filter.patient_mrn = { $regex: data.patientMrn.trim(), $options: "i" };
    if (data?.from || data?.to) {
      filter.created_date = {};
      if (data.from) filter.created_date.$gte = new Date(data.from).toISOString();
      if (data.to) filter.created_date.$lte = new Date(`${data.to}T23:59:59.999Z`).toISOString();
    }

    const rows = asList(
      await db.AuditEvent.filter(filter, {
        sort: "-created_date",
        limit: data?.limit || 100,
      }),
    );

    return { items: rows };
  });

export const listBreakGlass = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ status: z.enum(["pending", "justified", "not_justified", "all"]).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "audit.read" });

    const filter = { tenant_id: staff.tenant_id };
    if (data?.status && data.status !== "all") filter.review_status = data.status;

    const rows = asList(
      await db.BreakGlassEvent.filter(filter, { sort: "-created_date", limit: 100 }),
    );
    return { items: rows };
  });

export const reviewBreakGlass = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      eventId: z.string().min(1),
      outcome: z.enum(["justified", "not_justified"]),
      note: z.string().min(5).max(500),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "breakglass.review" });

    const event = await db.BreakGlassEvent.get(data.eventId).catch(() => null);
    if (!event || event.tenant_id !== staff.tenant_id) {
      throw Object.assign(new Error("Break-glass event not found."), { status: 404 });
    }

    const updated = await db.BreakGlassEvent.update(event.id, {
      review_status: data.outcome,
      reviewed_by_id: staff.user_id,
      reviewed_by_name: staff.full_name,
      reviewed_at: new Date().toISOString(),
      review_note: data.note,
    });

    await writeAudit(db, staff, {
      action: "update",
      resourceType: "BreakGlassEvent",
      resourceId: event.id,
      patientId: event.patient_id,
      patientMrn: event.patient_mrn || "",
      purpose: "privacy review",
      detail: `Break-glass access marked ${data.outcome.replace("_", " ")}: ${data.note}`,
      breakGlass: true,
    });

    return updated;
  });