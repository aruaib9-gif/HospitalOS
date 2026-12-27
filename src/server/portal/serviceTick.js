import "server-only";
// Promises that must be kept even when nobody is looking. Runs every five
// minutes with the other portal checks.
import { asList, writeAudit } from "@/server/hospital/access";
import { sendToPatient } from "@/server/portal/message";
import { changed, nowIso, today } from "@/server/portal/portal";
import { holdersOf, mailStaff, serviceSetting, systemActor, teamsOf, tellWriter, writerOf } from "@/server/portal/service";
import { LATE_TEXT, SERVICE_DEFAULT } from "@/lib/portal/serviceCore";

const HOUR = 3_600_000;
const admins = async (db, tenantId) => (await holdersOf(db, tenantId, "hospital_admin")).map((s) => s.user_id);

// Past the promised reply time: the lead is told, and the patient gets an apology.
async function chaseMessages(db) {
  const late = asList(await db.Conversation.filter({ status: "open", waiting: true, escalated_at: "", due_at: { $gt: "", $lte: nowIso() } }, { sort: "due_at", limit: 200 }));
  let done = 0;
  for (const row of late) {
    if (!changed(await db.Conversation.updateMany({ id: row.id, waiting: true, escalated_at: "" }, { $set: { escalated_at: nowIso() } }))) continue;
    const team = (await teamsOf(db, row.tenant_id)).find((t) => t.id === row.team_id);
    const alert = { headline: "A patient message is overdue", message: `A message to ${row.team_name} has waited longer than the time you promised. Please reply, or ask someone in the team to.`, path: `/patient-messages/${row.id}` };
    const told = (await mailStaff(db, row.tenant_id, [team?.lead_id], alert)) || (await mailStaff(db, row.tenant_id, await admins(db, row.tenant_id), { ...alert, message: `A message to ${row.team_name} is overdue and the team has no lead. Please choose one.`, path: "/admin/messages" }));
    await tellWriter(db, writerOf(row), { kind: "message_late", text: `${LATE_TEXT}. Your message is still waiting, and we have told the team lead. If it cannot wait, please call the hospital.` });
    await writeAudit(db, systemActor(row.tenant_id), { action: "escalate", resourceType: "Conversation", resourceId: row.id, patientId: row.patient_id, purpose: "patient message", detail: `Reply overdue. Told ${told || "nobody: no lead or administrator found"}` });
    done += 1;
  }
  return done;
}

// Nobody has acknowledged and the time is nearly up: the patient still gets
// their acknowledgement, and the register shows it was automatic.
async function acknowledgeComplaints(db) {
  const soon = new Date(Date.now() + HOUR).toISOString();
  const rows = asList(await db.Complaint.filter({ status: "received", acknowledged_at: "", ack_due_at: { $lte: soon } }, { sort: "ack_due_at", limit: 200 }));
  let done = 0;
  for (const row of rows) {
    const at = nowIso();
    const text = `Thank you for telling us. Your complaint is with ${row.owner_name || "the hospital"}, who will look into it and answer you.`;
    if (!changed(await db.Complaint.updateMany({ id: row.id, acknowledged_at: "" }, { $set: { acknowledged_at: at, acknowledged_by_name: "Automatic" }, $push: { history: { at, status: "received", text } } }))) continue;
    await tellWriter(db, writerOf(row), { kind: "complaint_update", text: `${text} Reference ${row.reference}.` });
    await mailStaff(db, row.tenant_id, row.owner_id ? [row.owner_id] : await admins(db, row.tenant_id), { headline: "A complaint nobody has opened", message: `Complaint ${row.reference} was acknowledged automatically because the time ran out. Please start looking into it.`, path: `/complaints/${row.id}` });
    await writeAudit(db, systemActor(row.tenant_id), { action: "acknowledge", resourceType: "Complaint", resourceId: row.id, patientId: row.patient_id, purpose: "complaint handling", detail: `${row.reference}: acknowledged automatically` });
    done += 1;
  }
  return done;
}

// Two hours of finished visits per check, so a short outage loses nobody.
async function askAfterVisits(db) {
  const settings = asList(await db.ServiceSetting.list({ limit: 500 }));
  const spans = [...new Set([SERVICE_DEFAULT.survey_hours, ...settings.filter((s) => s.survey_on).map((s) => s.survey_hours)])];
  let done = 0;
  for (const hours of spans) {
    const to = Date.now() - hours * HOUR;
    const visits = asList(await db.VisitJourney.filter({ status: "completed", completed_at: { $gte: new Date(to - 2 * HOUR).toISOString(), $lte: new Date(to).toISOString() } }, { sort: "completed_at", limit: 1000 }));
    if (!visits.length) continue;
    const patients = [...new Set(visits.map((v) => v.patient_id))];
    const [asked, links, proxies] = await Promise.all([
      db.VisitFeedback.filter({ journey_id: { $in: visits.map((v) => v.id) } }, { limit: 1000 }),
      db.PortalLink.filter({ patient_id: { $in: patients }, status: "active" }, { limit: 1000 }),
      db.ProxyRelationship.filter({ patient_id: { $in: patients }, status: "active", valid_to: { $gte: today() } }, { limit: 1000 }),
    ]);
    const known = new Set(asList(asked).map((f) => f.journey_id));
    const reachable = new Set([...asList(links), ...asList(proxies)].map((r) => r.patient_id));
    for (const visit of visits.filter((v) => !known.has(v.id) && reachable.has(v.patient_id))) {
      const setting = await serviceSetting(db, visit.tenant_id);
      if (!setting.survey_on || setting.survey_hours !== hours) continue;
      await db.VisitFeedback.create({ tenant_id: visit.tenant_id, patient_id: visit.patient_id, journey_id: visit.id, clinic_id: visit.clinic_id || "", clinic_name: visit.clinic_name || "Outpatient", visit_date: visit.journey_date, asked_at: nowIso(), status: "asked" });
      await sendToPatient(db, visit, { category: "reminder", kind: "feedback", text: "How was your visit? Open Feedback to tell us. It takes one minute." });
      done += 1;
    }
  }
  return done;
}

export async function runServiceTick(db) {
  return { overdue: await chaseMessages(db), acknowledged: await acknowledgeComplaints(db), surveys: await askAfterVisits(db) };
}

// Each morning: the owner hears once when a deadline is close.
export async function remindOwners(db) {
  const soonDay = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const [requests, complaints] = await Promise.all([
    db.DataRequest.filter({ status: { $in: ["received", "in_progress", "with_clinician"] }, reminded_at: "", due_on: { $lte: soonDay } }, { sort: "due_on", limit: 200 }),
    db.Complaint.filter({ status: { $in: ["received", "investigating"] }, reminded_at: "", due_at: { $lte: soon } }, { sort: "due_at", limit: 200 }),
  ]);
  const work = [
    ...asList(requests).map((row) => ["DataRequest", row, [row.owner_id, row.status === "with_clinician" ? row.clinician_id : ""], `/data-requests/${row.id}`, "Data request"]),
    ...asList(complaints).map((row) => ["Complaint", row, [row.owner_id], `/complaints/${row.id}`, "Complaint"]),
  ];
  for (const [entity, row, people, path, name] of work) {
    if (!changed(await db[entity].updateMany({ id: row.id, reminded_at: "" }, { $set: { reminded_at: nowIso() } }))) continue;
    const to = people.filter(Boolean);
    await mailStaff(db, row.tenant_id, to.length ? to : await admins(db, row.tenant_id), { headline: "A deadline is close", message: `${name} ${row.reference} must be answered soon.`, path });
  }
  return work.length;
}
