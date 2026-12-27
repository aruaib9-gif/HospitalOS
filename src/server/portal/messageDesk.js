import "server-only";
// The team inbox. Being in the team opens the conversation, not the chart: the
// chart keeps its own checks.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, notFound, requirePatientAccess, writeAudit } from "@/server/hospital/access";
import { cached } from "@/server/hospital/cache";
import { SCOPES, ageOn, effectiveScope, hidesConfidential } from "@/lib/portal/portalCore";
import { changed, nameOf, nowIso, portalSetting, today } from "@/server/portal/portal";
import { teamsOf, tellWriter, writerOf } from "@/server/portal/service";
import { CATEGORIES, isLate, senderLine } from "@/lib/portal/serviceCore";
import { openLink } from "@/server/portal/upload";

const id = z.string().min(1).max(60);
const PAGE = 40;
const refuse = (message, status = 400) => {
  throw new AccessError(message, "REFUSED", status);
};

const myTeams = async (db, staff) => (await teamsOf(db, staff.tenant_id)).filter((t) => t.lead_id === staff.user_id || t.member_ids.includes(staff.user_id));

const FILTERS = {
  waiting: { status: "open", waiting: true },
  priority: { status: "open", waiting: true, priority: true },
  late: { status: "open", waiting: true },
  answered: { status: "open", waiting: { $ne: true } },
  done: { status: { $in: ["resolved", "closed"] } },
};

export const listInbox = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ view: z.enum(Object.keys(FILTERS)), teamId: z.string().max(60), category: z.enum(["", ...Object.keys(CATEGORIES)]), cursor: z.string().max(500).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "message.handle", live: true });
    const teams = await myTeams(db, staff);
    if (!teams.length) return { teams: [], items: [], counts: {}, next: "" };
    const ids = teams.map((t) => t.id).filter((team) => !data.teamId || team === data.teamId);
    const base = { tenant_id: staff.tenant_id, team_id: { $in: ids } };
    const late = { due_at: { $lte: nowIso() } };
    const query = { ...base, ...FILTERS[data.view], ...(data.view === "late" ? late : {}), ...(data.category ? { category: data.category } : {}) };
    // Reads are limited for the whole app together, so a team shares its counts.
    const counts = cached(`inbox-counts:${[...ids].sort().join()}`, 60, () =>
      Promise.all([db.Conversation.count({ ...base, ...FILTERS.waiting }), db.Conversation.count({ ...base, ...FILTERS.priority }), db.Conversation.count({ ...base, ...FILTERS.late, ...late })]),
    );
    const [page, [waiting, priority, overdue]] = await Promise.all([db.Conversation.page(query, { sort: data.view === "done" || data.view === "answered" ? "-last_at" : "due_at", limit: PAGE, ...(data.cursor ? { cursor: data.cursor } : {}) }), counts]);
    // Priority messages lead the first page however many are due before them.
    const urgent = data.view === "waiting" && !data.cursor && page.has_more ? asList(await db.Conversation.filter({ ...query, priority: true }, { sort: "waiting_since", limit: PAGE })) : [];
    const seen = new Set(urgent.map((r) => r.id));
    const rest = page.items.filter((r) => !seen.has(r.id) && !(data.view === "waiting" && data.cursor && r.priority));
    const rows = [...urgent, ...(data.view === "waiting" ? rest.sort((a, b) => Number(!!b.priority) - Number(!!a.priority)) : rest)];
    const patients = rows.length ? asList(await db.Patient.filter({ tenant_id: staff.tenant_id, id: { $in: [...new Set(rows.map((r) => r.patient_id))] } }, { limit: 200 })) : [];
    const byId = Object.fromEntries(patients.map((p) => [p.id, p]));
    const now = Date.now();
    return {
      teams: teams.map((t) => ({ id: t.id, name: t.name })),
      counts: { waiting, priority, late: overdue },
      next: page.has_more ? page.next_cursor : "",
      items: rows.map((r) => {
        const patient = byId[r.patient_id];
        const hidden = patient.restricted;
        return {
          id: r.id,
          who: hidden ? "Restricted record" : senderLine(r.started_by_name, r.started_by_relation, nameOf(patient)),
          mrn: hidden ? "" : patient.mrn,
          subject: hidden ? "" : r.subject,
          team: r.team_name,
          wants: r.clinician_name || "",
          category: r.category,
          status: r.status,
          priority: !!r.priority,
          waiting: !!r.waiting,
          since: r.waiting ? r.waiting_since : r.last_at,
          due_at: r.waiting ? r.due_at : "",
          late: isLate(r, now),
        };
      }),
    };
  });

async function openRow(context, conversationId) {
  const db = context.db;
  const { staff, actor } = await authorize(db, context.user, { action: "message.handle" });
  const row = asList(await db.Conversation.filter({ tenant_id: staff.tenant_id, id: conversationId }, { limit: 1 }))[0];
  if (!row || !(await myTeams(db, staff)).some((t) => t.id === row.team_id)) throw notFound("Conversation");
  const patient = await db.Patient.get(row.patient_id);
  await requirePatientAccess(db, staff, patient);
  const audit = (action, detail, extra = {}) => writeAudit(db, staff, { action, resourceType: "Conversation", resourceId: row.id, patientId: patient.id, patientMrn: patient.mrn || "", purpose: "patient message", detail, ...extra });
  return { db, staff, actor, row, patient, audit };
}

// What the reader may be told. Worked out again each time, since a carer's
// access can end or shrink while a conversation is open.
async function carerNote(db, row, patient) {
  if (row.started_by_relation === "self") return "";
  const proxy = asList(await db.ProxyRelationship.filter({ tenant_id: row.tenant_id, patient_id: patient.id, proxy_user_id: row.started_by_id, status: "active", valid_to: { $gte: today() } }, { limit: 1 }))[0];
  if (!proxy) return "This person no longer has access to the patient's record. They cannot read a reply here.";
  const setting = await portalSetting(db, row.tenant_id);
  const scope = effectiveScope(proxy, patient.birth_date, today(), setting);
  const young = hidesConfidential(proxy.type, patient.birth_date, today(), setting);
  return `You are writing to a carer. They may know: ${SCOPES[scope].toLowerCase()}.${young ? " Do not mention private services such as sexual or mental health." : ""}`;
}

export const getInboxConversation = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ conversationId: id }))
  .handler(async ({ data, context }) => {
    const { db, actor, row, patient, audit } = await openRow(context, data.conversationId);
    const [messages, note] = await Promise.all([db.ConversationMessage.filter({ tenant_id: row.tenant_id, conversation_id: row.id }, { sort: "-at", limit: 200 }), carerNote(db, row, patient)]);
    await audit("read", `Read messages to ${row.team_name}`);
    const name = nameOf(patient);
    return {
      id: row.id,
      subject: row.subject,
      team: row.team_name,
      wants: row.clinician_name || "",
      category: CATEGORIES[row.category],
      status: row.status,
      priority: !!row.priority,
      waiting: !!row.waiting,
      since: row.waiting_since,
      due_at: row.waiting ? row.due_at : "",
      late: isLate(row, Date.now()),
      count: row.message_count,
      carer_note: note,
      can_save: actor.permissions.has("emr.write"),
      can_open_chart: actor.permissions.has("patient.read"),
      patient: { id: patient.id, name, mrn: patient.mrn, age: ageOn(patient.birth_date, today()) },
      messages: asList(messages).reverse().map((m) => ({
        id: m.id,
        side: m.side,
        by: m.side === "staff" ? m.author_name : senderLine(m.author_name, m.author_role, name),
        body: m.body,
        at: m.at,
        urgent: m.urgent_terms || [],
        files: (m.files || []).map((f) => f.name),
        saved: !!m.communication_id,
      })),
    };
  });

async function saveToRecord({ db, staff, actor, row, patient, audit }, message) {
  if (!actor.permissions.has("emr.write")) throw new AccessError("Only clinical staff can add to the patient's record.", "ROLE_DENIED");
  const asked = asList(await db.ConversationMessage.filter({ conversation_id: row.id, side: "patient", at: { $lte: message.at } }, { sort: "-at", limit: 1 }))[0];
  const saved = await db.ClinicalCommunication.create({
    tenant_id: row.tenant_id,
    patient_id: patient.id,
    conversation_id: row.id,
    message_id: message.id,
    team_name: row.team_name,
    confidential: !!row.confidential,
    subject: row.subject,
    question: asked?.body || "",
    asked_by: asked ? senderLine(asked.author_name, asked.author_role, nameOf(patient)) : "",
    body: message.body,
    author_id: message.author_id,
    author_name: message.author_name,
    sent_at: message.at,
    saved_by_name: staff.full_name,
    saved_at: nowIso(),
  });
  // Two people saving the same reply leave one copy.
  if (!changed(await db.ConversationMessage.updateMany({ id: message.id, communication_id: "" }, { $set: { communication_id: saved.id } }))) {
    await db.ClinicalCommunication.delete(saved.id);
    return;
  }
  await audit("create", "Reply saved to the clinical record", { resourceType: "ClinicalCommunication", resourceId: saved.id });
}

export const replyMessage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ conversationId: id, body: z.string().trim().min(2).max(4000), seen: z.number().int().min(1), save: z.boolean() }))
  .handler(async ({ data, context }) => {
    const opened = await openRow(context, data.conversationId);
    const { db, staff, actor, row, patient, audit } = opened;
    if (row.status === "closed") refuse("The patient has closed this conversation.");
    if (data.save && !actor.permissions.has("emr.write")) refuse("Only clinical staff can add to the patient's record.");
    const at = nowIso();
    const message = await db.ConversationMessage.create({ tenant_id: row.tenant_id, patient_id: patient.id, conversation_id: row.id, side: "staff", author_id: staff.user_id, author_name: staff.full_name, author_role: staff.role_label, body: data.body, files: [], urgent_terms: [], at });
    // Only if nothing new has arrived since this person read the conversation.
    const mine = changed(
      await db.Conversation.updateMany({ id: row.id, message_count: data.seen, status: { $ne: "closed" } }, { $inc: { message_count: 1 }, $set: { status: "open", waiting: false, waiting_since: "", due_at: "", priority: false, unread: true, last_at: at } }),
    );
    if (!mine) {
      await db.ConversationMessage.delete(message.id);
      refuse("Something new has been added. Read it, then send your reply again.", 409);
    }
    await audit("create", `Replied from ${row.team_name}`, { resourceType: "ConversationMessage", resourceId: message.id });
    if (data.save) await saveToRecord(opened, message);
    await tellWriter(db, writerOf(row), { kind: "message_reply", text: "The hospital has replied to your message. Open Messages to read it." });
    return { ok: true };
  });

export const saveReply = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ conversationId: id, messageId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openRow(context, data.conversationId);
    const message = asList(await opened.db.ConversationMessage.filter({ conversation_id: opened.row.id, id: data.messageId, side: "staff" }, { limit: 1 }))[0];
    if (!message) throw notFound("Reply");
    if (!message.communication_id) await saveToRecord(opened, message);
    return { ok: true };
  });

export const resolveConversation = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ conversationId: id, seen: z.number().int().min(1) }))
  .handler(async ({ data, context }) => {
    const { db, staff, row, audit } = await openRow(context, data.conversationId);
    const mine = await db.Conversation.updateMany(
      { id: row.id, status: "open", message_count: data.seen },
      { $set: { status: "resolved", waiting: false, waiting_since: "", due_at: "", priority: false, unread: true, ended_by_name: staff.full_name, ended_at: nowIso() } },
    );
    if (!changed(mine)) refuse("Something new has been added. Read it first.", 409);
    await audit("update", "Marked as resolved");
    await tellWriter(db, writerOf(row), { kind: "message_resolved", text: "The hospital has marked your conversation as finished. Write again if you still need help." });
    return { ok: true };
  });

export const openInboxFile = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ conversationId: id, messageId: id, index: z.number().int().min(0).max(9) }))
  .handler(async ({ data, context }) => {
    const { db, row, audit } = await openRow(context, data.conversationId);
    const message = asList(await db.ConversationMessage.filter({ conversation_id: row.id, id: data.messageId }, { limit: 1 }))[0];
    const file = message?.files?.[data.index];
    if (!file) throw notFound("File");
    await audit("read", `Opened attachment: ${file.name}`, { resourceType: "ConversationMessage", resourceId: message.id });
    return openLink(file);
  });
