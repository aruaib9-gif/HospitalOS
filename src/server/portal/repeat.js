import "server-only";
// Keeps a patient's repeat request in step with the prescription made for it.
import { asList } from "@/server/hospital/access";
import { sendToPatient } from "@/server/portal/message";
import { changed, nowIso } from "@/server/portal/portal";

const OPEN = ["approved", "ready"];
const CANNOT_SUPPLY = "The pharmacy cannot supply this one. Please call or visit your clinic.";

export const tellMedicine = (db, about) => sendToPatient(db, { tenant_id: about.tenant_id, patient_id: about.patient_id }, { category: "service", kind: "medicine_request", text: "There is news about something you asked for. Log in and open Medicines to view it.", clinical: true });

/** status: "ready" | "collected" | "declined". Does nothing for an ordinary prescription. */
export async function repeatMoved(db, order, status) {
  if (!order.repeat_of) return false;
  const row = asList(await db.RepeatRequest.filter({ tenant_id: order.tenant_id, new_order_id: order.id, status: { $in: OPEN } }, { limit: 1 }))[0];
  if (!row || row.status === status) return false;
  const fields = status === "ready" ? { ready_at: nowIso() } : status === "declined" ? { reason: CANNOT_SUPPLY, decided_at: nowIso() } : {};
  if (!changed(await db.RepeatRequest.updateMany({ id: row.id, status: row.status }, { $set: { status, ...fields } }))) return false;
  if (status !== "collected") await tellMedicine(db, row);
  return true;
}
