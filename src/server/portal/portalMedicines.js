import "server-only";
// Medicines as the patient sees them, and asking for a repeat.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList } from "@/server/hospital/access";
import { shapeMedicines } from "@/lib/portal/medicineCore";
import { auditPortal, nowIso } from "@/server/portal/portal";
import { facility, openFull, privateContext } from "@/server/portal/record";

const id = z.string().min(1).max(60);

async function visibleMedicines({ portal, db, person, own }) {
  const [context, orders, dispenses, repeats] = await Promise.all([
    privateContext(portal, person),
    db.DrugOrder.filter(own, { sort: "-prescribed_at", limit: 100 }),
    db.Dispense.filter({ ...own, status: "completed" }, { sort: "-completed_at", limit: 200 }),
    db.RepeatRequest.filter(own, { sort: "-requested_at", limit: 50 }),
  ]);
  const rows = asList(orders);
  return { rows, shaped: shapeMedicines(person, { ...context.raw, orders: rows, dispenses: asList(dispenses), repeats: asList(repeats) }, context.view) };
}

export const getMedicines = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId);
    const [{ shaped }, { phone }] = await Promise.all([visibleMedicines(opened), facility(opened.db, opened.person.tenant_id)]);
    await auditPortal(opened.portal, opened.person, { action: "read", resourceType: "DrugOrder", detail: `Opened medicines (${shaped.medicines.length})` });
    return { ...shaped, phone };
  });

export const requestRepeat = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, orderId: id, note: z.string().trim().max(300) }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId, { live: true });
    const { portal, db, person, own } = opened;
    const { rows, shaped } = await visibleMedicines(opened);
    if (!shaped.medicines.find((m) => m.id === data.orderId)?.can_repeat) throw new AccessError("You cannot ask for this one online. Please call your clinic.", "REFUSED", 400);
    const order = rows.find((o) => o.id === data.orderId);
    const row = await db.RepeatRequest.create({
      ...own,
      branch_id: order.branch_id || "",
      order_id: order.id,
      drug_name: order.drug_name,
      prescriber_id: order.signed_by_id || order.prescribed_by_id || "",
      prescriber_name: order.signed_by_name || order.prescribed_by_name || "",
      note: data.note,
      status: "requested",
      requested_by_id: portal.user.id,
      requested_by_name: portal.account.display_name,
      requested_at: nowIso(),
    });
    await auditPortal(portal, person, { action: "create", resourceType: "RepeatRequest", resourceId: row.id, detail: `Asked for a repeat of ${order.drug_name}` });
    return { ok: true };
  });
