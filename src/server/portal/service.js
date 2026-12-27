import "server-only";
// Shared by messages, feedback, complaints and data requests: the hospital's
// rules, who is responsible, and how the patient or a member of staff is told.
import { after } from "next/server";
import { asList } from "@/server/hospital/access";
import { pickChannel } from "@/lib/hospital/bookingCore";
import { cached } from "@/server/hospital/cache";
import { preferenceOf } from "@/server/portal/message";
import { hidesConfidential } from "@/lib/portal/portalCore";
import { mailStaffAlert } from "@/server/portal/mail";
import { accountOf, newCode, notify, portalSetting, today } from "@/server/portal/portal";
import { facility } from "@/server/portal/record";
import { SERVICE_DEFAULT, reference } from "@/lib/portal/serviceCore";

export const serviceSetting = (db, tenantId) =>
  cached(`service-setting:${tenantId}`, 60, async () => ({ ...SERVICE_DEFAULT, ...asList(await db.ServiceSetting.filter({ tenant_id: tenantId }, { sort: "created_date", limit: 1 }))[0] }));

export const teamsOf = (db, tenantId) => cached(`message-teams:${tenantId}`, 60, async () => asList(await db.MessageTeam.filter({ tenant_id: tenantId }, { sort: "name", limit: 100 })));

export const holidaysOf = (db, tenantId) =>
  cached(`holidays:${tenantId}`, 600, async () => asList(await db.PublicHoliday.filter({ tenant_id: tenantId, date: { $gte: today() } }, { sort: "date", limit: 100 })).map((h) => h.date));

export async function emergencyPhone(db, tenantId) {
  return (await serviceSetting(db, tenantId)).emergency_phone || (await facility(db, tenantId)).phone;
}

export const newReference = (prefix) => reference(prefix, newCode());

export async function parentGate(db, person) {
  return hidesConfidential(person.relation, person.birth_date, today(), await portalSetting(db, person.tenant_id));
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export async function staffByIds(db, tenantId, userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  return ids.length ? asList(await db.StaffProfile.filter({ tenant_id: tenantId, user_id: { $in: ids }, is_active: true }, { limit: 300 })) : [];
}

export async function holdersOf(db, tenantId, role) {
  const rows = asList(await db.UserRoleAssignment.filter({ tenant_id: tenantId, role_key: role, is_active: true }, { sort: "created_date", limit: 300 }));
  return staffByIds(db, tenantId, rows.map((r) => r.user_id));
}

// The person named in the rules, else the first holder of each role in turn,
// so a request is never left without an owner.
export async function ownerFor(db, tenantId, namedId, roles) {
  const named = (await staffByIds(db, tenantId, [namedId]))[0];
  if (named) return { id: named.user_id, name: named.full_name };
  for (const role of roles) {
    const holder = (await holdersOf(db, tenantId, role))[0];
    if (holder) return { id: holder.user_id, name: holder.full_name };
  }
  return { id: "", name: "" };
}

export const DATA_OWNERS = ["privacy_officer", "records_officer", "hospital_admin"];
export const COMPLAINT_OWNERS = ["medical_director", "hospital_admin"];

// Never a patient's name or words: those wait behind sign-in.
export async function mailStaff(db, tenantId, userIds, { headline, message, path }) {
  const staff = (await staffByIds(db, tenantId, userIds)).filter((s) => s.user_email);
  for (const person of staff) {
    try {
      await mailStaffAlert(person.user_email, { headline, message, path });
    } catch (error) {
      console.error("staff alert not sent", error); // The item still shows on their list.
    }
  }
  return staff.map((s) => s.full_name).join(", ");
}

// After the response, so nobody waits for the emails to go.
export const mailStaffSoon = (...args) => after(mailStaff(...args));

// ---------------------------------------------------------------------------
// Patients
// ---------------------------------------------------------------------------

// Tells only the person who wrote in. A carer's question is answered to the
// carer, and a patient's never reaches a carer.
export async function tellWriter(db, about, { kind, text }) {
  const account = await accountOf(db, about.user_id);
  if (account?.status !== "active") return;
  const own = about.relation === "self";
  if (!own) {
    const live = await db.ProxyRelationship.count({ patient_id: about.patient_id, proxy_user_id: about.user_id, status: "active", valid_to: { $gte: today() } });
    if (!live) return;
  }
  const quiet = own && pickChannel(await preferenceOf(db, about.tenant_id, about.patient_id), "service", new Set(["email"])) === "portal";
  await notify(db, { userId: about.user_id, email: account.email, tenantId: about.tenant_id, kind, text, channel: quiet ? "portal" : "email", ...(quiet ? { send: null } : {}) });
}

export const writerOf = (row) => ({ tenant_id: row.tenant_id, patient_id: row.patient_id, user_id: row.submitted_by_id || row.started_by_id, relation: row.submitted_by_relation || row.started_by_relation });

export const systemActor = (tenantId) => ({ tenant_id: tenantId, full_name: "Patient portal", staff_role: "system" });
