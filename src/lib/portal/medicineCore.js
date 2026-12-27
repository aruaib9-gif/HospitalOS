// How prescriptions look to a patient. Pure functions, no database.
import { plainInstructions } from "../hospital/formulary.js";
import { privacyRules } from "./portalCore.js";

const SHOWN = ["active", "partially_dispensed", "dispensed", "completed", "stopped"];
// HIV medicines and contraceptives say as much as the test or visit would.
export const PRIVATE_ATC = /^(J05A|G03A|G02B)/;
// Once a repeat is collected, the next one is asked for on the new prescription.
const BLOCKS_REPEAT = ["requested", "approved", "ready", "collected"];
const REPEAT_WINDOW_DAYS = 180;

const lagosDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

function lastDay(order) {
  const start = Date.parse(order.dispensed_at || order.signed_at || order.prescribed_at);
  return Number.isNaN(start) ? "" : lagosDay(start + Math.max(0, (order.duration_days || 1) - 1) * 86_400_000);
}

export function medicineState(order, day) {
  if (order.status === "stopped") return "stopped";
  if (order.status === "active" || order.status === "partially_dispensed") return "current";
  return lastDay(order) >= day ? "current" : "finished";
}

export function canRepeat(order, repeats, day) {
  if (!order.repeatable || order.is_controlled || !["dispensed", "completed", "partially_dispensed"].includes(order.status)) return false;
  if (lagosDay(Date.parse(`${lastDay(order)}T12:00:00Z`) + REPEAT_WINDOW_DAYS * 86_400_000) < day) return false;
  return !repeats.some((r) => r.order_id === order.id && BLOCKS_REPEAT.includes(r.status));
}

/** raw: { orders, dispenses, repeats, encounters, appointments } */
export function shapeMedicines(person, raw, view) {
  if (person.unverified || person.scope !== "full") return { medicines: [], locked: "", notes: [] };
  const rules = privacyRules(person, { ...raw, orders: [] }, view);
  let locked = "";
  const medicines = [];
  for (const order of raw.orders) {
    if (!SHOWN.includes(order.status)) continue;
    const isPrivate = rules.visitPrivate(order.encounter_id) || PRIVATE_ATC.test(order.atc_code || "");
    if (rules.parentGate && (rules.listUnknown || isPrivate)) continue;
    if (isPrivate && !rules.opensSensitive) {
      locked = rules.lock;
      medicines.push({ id: order.id, name: "Private medicine", locked: rules.lock, state: medicineState(order, view.day) });
      continue;
    }
    const given = raw.dispenses.filter((d) => d.order_id === order.id && d.status === "completed").sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1));
    const brandOf = (dispense) => [...new Set((dispense?.items || []).map((i) => i.brand_name).filter(Boolean))].join(", ");
    const repeat = raw.repeats.filter((r) => r.order_id === order.id).sort((a, b) => (a.requested_at < b.requested_at ? 1 : -1))[0];
    medicines.push({
      id: order.id,
      name: order.drug_name,
      brand: brandOf(given[0]),
      how: plainInstructions(order),
      prescriber: order.signed_by_name || order.prescribed_by_name || "",
      at: order.signed_at || order.prescribed_at,
      until: lastDay(order),
      doses: order.doses_per_day || 0,
      days: order.duration_days || 0,
      // Two rows for one medicine under "Taking now" could mean a double dose.
      state: repeat?.status === "collected" ? "finished" : medicineState(order, view.day),
      replaced: repeat?.status === "collected",
      stopped_at: order.stopped_at || "",
      waiting: order.status === "active",
      owed: order.status === "partially_dispensed" ? order.quantity_owed || 0 : 0,
      given: given.map((d) => ({ id: d.id, at: d.completed_at, quantity: d.quantity_total, brand: brandOf(d) })),
      repeat: repeat ? { status: repeat.status, at: repeat.decided_at || repeat.requested_at, reason: repeat.reason || "" } : null,
      can_repeat: canRepeat(order, raw.repeats, view.day),
    });
  }
  return { medicines, locked, notes: rules.parentGate ? ["Some services for young people are private and are not shown here."] : [] };
}
