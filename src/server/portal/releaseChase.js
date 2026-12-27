import "server-only";
// Every morning: reminds clinicians about held results, then tells the head of
// department. Also catches results that were filed without a release decision.
import { asList, writeAudit } from "@/server/hospital/access";
import { mailStaffAlert } from "@/server/portal/mail";
import { changed, nowIso } from "@/server/portal/portal";
import { recordRelease, releaseSetting, systemActor } from "@/server/portal/release";
import { chaseDue, daysHeld } from "@/lib/portal/releaseCore";

const RELEASED_FIELDS = { lab: ["LabOrder", { entered_in_error: { $ne: true } }], imaging: ["ImagingOrder", {}] };

async function catchMissed(db) {
  let added = 0;
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const until = new Date(Date.now() - 10 * 60_000).toISOString();
  for (const [source, [entity, extra]] of Object.entries(RELEASED_FIELDS)) {
    const orders = asList(await db[entity].filter({ status: "released", released_at: { $gte: since, $lte: until }, ...extra }, { sort: "-released_at", limit: 1000 }));
    if (!orders.length) continue;
    const known = new Set(asList(await db.ResultRelease.filter({ order_id: { $in: orders.map((o) => o.id) } }, { limit: 1000 })).map((r) => r.order_id));
    for (const order of orders.filter((o) => !known.has(o.id))) {
      await recordRelease(db, source, order);
      added += 1;
    }
  }
  return added;
}

const holders = async (db, tenantId, role) =>
  asList(await db.UserRoleAssignment.filter({ tenant_id: tenantId, role_key: role, is_active: true }, { limit: 20 })).map((a) => a.user_id).filter(Boolean);

// The clinic's named head, else the medical director, else the administrator.
async function headsFor(db, row, setting) {
  const named = setting.heads.find((h) => h.department === row.department && h.user_id);
  const ids = named ? [named.user_id] : await holders(db, row.tenant_id, "medical_director");
  return ids.length ? { due: "escalate", to: ids } : { due: "no_head", to: await holders(db, row.tenant_id, "hospital_admin") };
}

const LIST = "/results-to-release";
const mailText = (due, count) =>
  ({
    remind: { headline: `${count} waiting for you`, message: "Please release each one to the patient, or record that you have discussed it.", path: LIST },
    escalate: { headline: `${count} overdue`, message: "The doctor who asked for the test has not released it to the patient. Please follow it up.", path: LIST },
    // An administrator cannot open results, so they are asked to name someone who can.
    no_head: { headline: `${count} overdue`, message: "No head of department or medical director is set, so nobody has been asked to follow this up. Please name one.", path: "/admin/results" },
  })[due];

async function email(db, tenantId, userIds, variables) {
  const staff = userIds.length ? asList(await db.StaffProfile.filter({ tenant_id: tenantId, user_id: { $in: userIds }, is_active: true }, { limit: 20 })) : [];
  for (const person of staff.filter((s) => s.user_email)) {
    try {
      await mailStaffAlert(person.user_email, { ...variables, headline: `Test results: ${variables.headline}` });
    } catch (error) {
      console.error("held-result email not sent", error); // The result still shows on their list.
    }
  }
  return { names: staff.map((s) => s.full_name).join(", ") };
}

export async function runReleaseChase(db) {
  const done = { added: await catchMissed(db), reminded: 0, escalated: 0 };
  const now = Date.now();
  const mail = new Map();
  for (const row of asList(await db.ResultRelease.filter({ status: "held", escalated_at: "" }, { sort: "held_at", limit: 1000 }))) {
    const setting = await releaseSetting(db, row.tenant_id);
    const due = chaseDue(row, setting, now);
    if (!due) continue;
    const { due: letter, to } = due === "remind" ? { due, to: [row.clinician_id].filter(Boolean) } : await headsFor(db, row, setting);
    const fields = due === "remind" ? { reminded_at: nowIso() } : { escalated_at: nowIso(), escalated_to_ids: to };
    if (!changed(await db.ResultRelease.updateMany({ id: row.id, status: "held" }, { $set: fields }))) continue;
    await writeAudit(db, systemActor(row.tenant_id), {
      action: due === "remind" ? "update" : "escalate",
      resourceType: "ResultRelease",
      resourceId: row.id,
      patientId: row.patient_id,
      purpose: "patient portal",
      detail: due === "remind" ? `Reminded ${row.clinician_name}: held ${daysHeld(row, now)} days` : `Held ${daysHeld(row, now)} days, passed to the head of department`,
    });
    done[due === "remind" ? "reminded" : "escalated"] += 1;
    const key = `${row.tenant_id}|${letter}|${to.join()}`;
    const group = mail.get(key) || { tenantId: row.tenant_id, due: letter, to, rows: [] };
    group.rows.push(row);
    mail.set(key, group);
  }
  // One email per person, however many results are waiting.
  for (const { tenantId, due, to, rows } of mail.values()) {
    const count = rows.length === 1 ? "1 result is" : `${rows.length} results are`;
    const { names } = await email(db, tenantId, to, mailText(due, count));
    if (due !== "remind") for (const row of rows) await db.ResultRelease.update(row.id, { escalated_to_name: names });
  }
  return done;
}
