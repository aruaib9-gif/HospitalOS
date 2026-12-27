import "server-only";
// Messages between a patient (or their carer) and a hospital team.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, notFound } from "@/server/hospital/access";
import { auditPortal, loadPortal, nowIso, requirePerson } from "@/server/portal/portal";
import { emergencyPhone, holidaysOf, mailStaffSoon, parentGate, serviceSetting, staffByIds, teamsOf } from "@/server/portal/service";
import { CATEGORIES, LATE_TEXT, MAX_FILES, categoriesFor, days, isLate, seesConversation, senderLine, urgentTerms, workingDue } from "@/lib/portal/serviceCore";
import { checkUploads, openLink } from "@/server/portal/upload";

const id = z.string().min(1).max(60);
const DAILY_LIMIT = 20;
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context, patientId, options) {
  const portal = await loadPortal(context, options);
  const person = await requirePerson(portal, patientId);
  if (person.unverified) throw notFound("Record");
  return { portal, db: portal.db, person, own: { tenant_id: person.tenant_id, patient_id: person.id }, gate: await parentGate(portal.db, person) };
}

async function openConversation(context, data, options) {
  const opened = await open(context, data.patientId, options);
  const row = asList(await opened.db.Conversation.filter({ ...opened.own, id: data.conversationId }, { limit: 1 }))[0];
  if (!row || !seesConversation(opened.person, opened.portal.user.id, row, opened.gate)) throw notFound("Conversation");
  return { ...opened, row };
}

function shape(row, person) {
  const late = isLate(row, Date.now());
  return {
    id: row.id,
    team: row.team_name,
    subject: row.subject,
    category: CATEGORIES[row.category],
    status: row.status,
    from: senderLine(row.started_by_name, row.started_by_relation, person.name),
    by_carer: row.started_by_relation !== "self",
    at: row.last_at,
    unread: !!row.unread,
    late: late ? LATE_TEXT : "",
    due_at: row.status === "open" && row.waiting ? row.due_at : "",
  };
}

const openTeams = async (db, person, gate) => (await teamsOf(db, person.tenant_id)).filter((t) => t.is_active && !(gate && t.confidential));

export const getMessages = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, cursor: z.string().max(500).optional() }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, own, gate } = await open(context, data.patientId);
    const mine = person.relation === "self" ? own : { ...own, started_by_id: portal.user.id };
    const [page, teams, phone] = await Promise.all([
      db.Conversation.page(mine, { sort: "-last_at", limit: 30, ...(data.cursor ? { cursor: data.cursor } : {}) }),
      openTeams(db, person, gate),
      emergencyPhone(db, person.tenant_id),
    ]);
    const rows = page.items.filter((row) => seesConversation(person, portal.user.id, row, gate));
    await auditPortal(portal, person, { action: "read", resourceType: "Conversation", detail: "Opened messages" });
    return { open: teams.length > 0 && !!phone, items: rows.map((row) => shape(row, person)), next: page.has_more ? page.next_cursor : "" };
  });

export const getMessageForm = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const { db, person, gate } = await open(context, data.patientId);
    const [teams, setting, phone] = await Promise.all([openTeams(db, person, gate), serviceSetting(db, person.tenant_id), emergencyPhone(db, person.tenant_id)]);
    let people = [];
    if (setting.named_clinicians) {
      const doctors = new Set(asList(await db.UserRoleAssignment.filter({ tenant_id: person.tenant_id, role_key: "doctor", is_active: true }, { limit: 200 })).map((r) => r.user_id));
      people = await staffByIds(db, person.tenant_id, teams.flatMap((t) => t.member_ids).filter((member) => doctors.has(member)));
    }
    const named = Object.fromEntries(people.map((p) => [p.user_id, p.full_name]));
    return {
      open: teams.length > 0 && !!phone,
      phone,
      urgent_words: setting.urgent_words,
      categories: categoriesFor(person.scope),
      teams: teams.map((t) => ({ id: t.id, name: t.name, reply: `Replies within ${days(t.reply_days)}`, clinicians: t.member_ids.filter((m) => named[m]).map((m) => ({ id: m, name: named[m] })) })),
    };
  });

export const getConversation = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, conversationId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, row } = await openConversation(context, data);
    const [messages, setting, phone] = await Promise.all([
      db.ConversationMessage.filter({ conversation_id: row.id, tenant_id: row.tenant_id }, { sort: "-at", limit: 200 }),
      serviceSetting(db, person.tenant_id),
      emergencyPhone(db, person.tenant_id),
    ]);
    // The new-message mark belongs to whoever is waiting for the answer.
    if (row.unread && row.started_by_id === portal.user.id) await db.Conversation.update(row.id, { unread: false });
    await auditPortal(portal, person, { action: "read", resourceType: "Conversation", resourceId: row.id, detail: `Read messages with ${row.team_name}` });
    return {
      ...shape(row, person),
      phone,
      urgent_words: setting.urgent_words,
      messages: asList(messages).reverse().map((m) => ({
        id: m.id,
        mine: m.author_id === portal.user.id,
        by: m.side === "staff" ? `${m.author_name}, ${row.team_name}` : senderLine(m.author_name, m.author_role, person.name),
        body: m.body,
        at: m.at,
        files: (m.files || []).map((f) => f.name),
      })),
    };
  });

const Body = {
  patientId: id,
  body: z.string().trim().min(2, "Write your message.").max(4000),
  files: z.array(z.object({ uri: z.string().min(3).max(600), name: z.string().trim().min(1).max(200) })).max(MAX_FILES),
  accepted: z.literal(true, "Please tick that this is not an emergency."),
  urgentRead: z.boolean(),
};

export const sendMessage = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.union([
      z.object({ ...Body, conversationId: id }),
      z.object({ ...Body, teamId: id, category: z.enum(Object.keys(CATEGORIES)), subject: z.string().trim().min(3).max(120), clinicianId: z.string().max(60) }),
    ]),
  )
  .handler(async ({ data, context }) => {
    const existing = data.conversationId ? await openConversation(context, data, { live: true }) : null;
    const { portal, db, person, own, gate } = existing || (await open(context, data.patientId, { live: true }));
    let row = existing?.row;
    const [setting, phone, holidays, allTeams] = await Promise.all([serviceSetting(db, person.tenant_id), emergencyPhone(db, person.tenant_id), holidaysOf(db, person.tenant_id), teamsOf(db, person.tenant_id)]);
    const team = allTeams.find((t) => t.id === (row?.team_id || data.teamId) && t.is_active && !(gate && t.confidential));
    if (!team || !phone) refuse("This team is not taking messages now. Please call the hospital.");
    if (!row && !categoriesFor(person.scope).includes(data.category)) refuse("Your access does not cover that kind of question.");
    const named = data.clinicianId ? (await staffByIds(db, person.tenant_id, [data.clinicianId]))[0] : null;
    if (data.clinicianId && !(setting.named_clinicians && named && team.member_ids.includes(named.user_id))) refuse("That person cannot be chosen. Send your message to the team.");

    // The screen shows this notice before sending; nothing gets past without it.
    const terms = urgentTerms(`${data.subject || ""} ${data.body}`, setting.urgent_words);
    if (terms.length && !data.urgentRead) refuse(`This may be an emergency. Call ${phone} or come to the hospital now.`);

    const since = new Date(Date.now() - 86_400_000).toISOString();
    if ((await db.ConversationMessage.count({ author_id: portal.user.id, side: "patient", at: { $gte: since } })) >= DAILY_LIMIT) refuse(`That is a lot of messages for one day. Please call ${phone}.`);
    const files = await checkUploads(data.files, { userId: portal.user.id, tenantId: person.tenant_id });

    const at = nowIso();
    const wait = { waiting: true, waiting_since: at, due_at: workingDue(at, team.reply_days, holidays), escalated_at: "" };
    if (!row) {
      row = await db.Conversation.create({
        ...own,
        ...wait,
        team_id: team.id,
        team_name: team.name,
        confidential: !!team.confidential,
        clinician_id: named?.user_id || "",
        clinician_name: named?.full_name || "",
        category: data.category,
        subject: data.subject,
        status: "open",
        priority: terms.length > 0,
        started_by_id: portal.user.id,
        started_by_name: portal.account.display_name,
        started_by_relation: person.relation,
        last_at: at,
        message_count: 1,
      });
    } else {
      // The count moves first, so a reply being written now is told to look again.
      await db.Conversation.updateMany({ id: row.id }, { $inc: { message_count: 1 }, $set: { status: "open", last_at: at, ...(terms.length ? { priority: true } : {}) } });
      await db.Conversation.updateMany({ id: row.id, waiting: { $ne: true } }, { $set: wait });
    }
    const message = await db.ConversationMessage.create({ ...own, conversation_id: row.id, side: "patient", author_id: portal.user.id, author_name: portal.account.display_name, author_role: person.relation, body: data.body, files, urgent_terms: terms, warning_accepted: true, at });
    await auditPortal(portal, person, { action: "create", resourceType: "ConversationMessage", resourceId: message.id, detail: `Message to ${team.name}${terms.length ? ". Marked priority" : ""}` });
    if (terms.length) mailStaffSoon(db, person.tenant_id, [team.lead_id, ...team.member_ids], { headline: "Priority patient message", message: `A message to ${team.name} has words that may mean an emergency. Please read it now.`, path: `/patient-messages/${row.id}` });
    return { id: row.id };
  });

export const closeConversation = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, conversationId: id }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, row } = await openConversation(context, data, { live: true });
    await db.Conversation.updateMany({ id: row.id, status: { $ne: "closed" } }, { $set: { status: "closed", waiting: false, due_at: "", priority: false, ended_by_name: portal.account.display_name, ended_at: nowIso() } });
    await auditPortal(portal, person, { action: "close", resourceType: "Conversation", resourceId: row.id, detail: `Closed the conversation with ${row.team_name}` });
    return { ok: true };
  });

export const openMyFile = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, conversationId: id, messageId: id, index: z.number().int().min(0).max(MAX_FILES - 1) }))
  .handler(async ({ data, context }) => {
    const { portal, db, person, row } = await openConversation(context, data);
    const message = asList(await db.ConversationMessage.filter({ conversation_id: row.id, id: data.messageId }, { limit: 1 }))[0];
    const file = message?.files?.[data.index];
    if (!file) throw notFound("File");
    await auditPortal(portal, person, { action: "read", resourceType: "ConversationMessage", resourceId: message.id, detail: `Opened attachment: ${file.name}` });
    return openLink(file);
  });
