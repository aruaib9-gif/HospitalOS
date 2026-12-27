import "server-only";
// Set up by the hospital: message teams, and the promises made to patients.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, notFound, writeAudit } from "@/server/hospital/access";
import { forget } from "@/server/hospital/cache";
import { staffByIds } from "@/server/portal/service";
import { SERVICE_DEFAULT } from "@/lib/portal/serviceCore";

const id = z.string().min(1).max(60);
const whole = (min, max) => z.number().int().min(min).max(max);
const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

async function open(context) {
  const db = context.db;
  const { staff, tenant } = await authorize(db, context.user, { action: "portal.configure" });
  return { db, staff, tenant };
}

export const getServiceRules = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, staff, tenant } = await open(context);
    const own = { tenant_id: staff.tenant_id };
    const [settings, teams, people] = await Promise.all([
      db.ServiceSetting.filter(own, { sort: "created_date", limit: 1 }),
      db.MessageTeam.filter(own, { sort: "name", limit: 100 }),
      db.StaffProfile.filter({ ...own, is_active: true }, { sort: "full_name", limit: 500 }),
    ]);
    const saved = asList(settings)[0];
    return {
      rules: Object.fromEntries(Object.keys(SERVICE_DEFAULT).map((key) => [key, saved?.[key] ?? SERVICE_DEFAULT[key]])),
      saved: !!saved,
      tenant_phone: tenant.phone || "",
      teams: asList(teams).map(({ id: teamId, name, reply_days: replyDays, member_ids: members, lead_id: lead, confidential, is_active: active }) => ({ id: teamId, name, reply_days: replyDays, member_ids: members, lead_id: lead, confidential: !!confidential, is_active: active })),
      staff: asList(people).filter((s) => s.user_id).map((s) => ({ id: s.user_id, name: s.full_name })),
    };
  });

export const saveServiceRules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      emergency_phone: z.string().trim().regex(/^\+?[0-9 ()-]{3,20}$/, "Check the emergency number."),
      named_clinicians: z.boolean(),
      urgent_words: z.array(z.string().trim().min(3).max(60)).max(100),
      survey_on: z.boolean(),
      survey_hours: whole(1, 24),
      ack_days: whole(1, 10),
      complaint_days: whole(1, 90),
      complaint_owner_id: z.string().max(60),
      data_days: whole(1, 90),
      data_owner_id: z.string().max(60),
      copy_days: whole(1, 90),
      report_fee_kobo: whole(0, 100_000_000),
      retention_years: whole(1, 50),
    }),
  )
  .handler(async ({ data, context }) => {
    const { db, staff } = await open(context);
    const owners = [data.complaint_owner_id, data.data_owner_id].filter(Boolean);
    if ((await staffByIds(db, staff.tenant_id, owners)).length !== new Set(owners).size) refuse("Choose owners who still work here.");
    const next = { ...data, updated_by_name: staff.full_name };
    const row = asList(await db.ServiceSetting.filter({ tenant_id: staff.tenant_id }, { sort: "created_date", limit: 1 }))[0];
    if (row) await db.ServiceSetting.update(row.id, next);
    else await db.ServiceSetting.create({ tenant_id: staff.tenant_id, ...next });
    forget(`service-setting:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "ServiceSetting", detail: `Message and request rules saved: ${Object.entries(data).filter(([key]) => key !== "urgent_words").map(([key, value]) => `${key} ${value}`).join(", ")}`.slice(0, 900) });
    return { ok: true };
  });

export const saveMessageTeam = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().max(60), name: z.string().trim().min(3).max(80), reply_days: whole(1, 10), member_ids: z.array(id).max(100), lead_id: id, confidential: z.boolean(), is_active: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { db, staff } = await open(context);
    const { id: teamId, ...fields } = data;
    fields.member_ids = [...new Set([...fields.member_ids, fields.lead_id])];
    const people = await staffByIds(db, staff.tenant_id, fields.member_ids);
    const lead = people.find((p) => p.user_id === fields.lead_id);
    if (!lead) refuse("Choose a team lead who still works here.");
    const next = { ...fields, member_ids: people.map((p) => p.user_id), lead_name: lead.full_name, updated_by_name: staff.full_name };
    if (teamId) {
      const row = asList(await db.MessageTeam.filter({ tenant_id: staff.tenant_id, id: teamId }, { limit: 1 }))[0];
      if (!row) throw notFound("Team");
      await db.MessageTeam.update(row.id, next);
      // Conversations already open follow the team's name and privacy.
      await db.Conversation.updateMany({ tenant_id: staff.tenant_id, team_id: row.id, $or: [{ team_name: { $ne: next.name } }, { confidential: { $ne: next.confidential } }] }, { $set: { team_name: next.name, confidential: next.confidential } });
    } else await db.MessageTeam.create({ tenant_id: staff.tenant_id, ...next });
    forget(`message-teams:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "MessageTeam", resourceId: teamId, detail: `Message team saved: ${next.name}, lead ${next.lead_name}, ${next.member_ids.length} member(s), ${next.is_active ? "open" : "closed"}` });
    return { ok: true };
  });

// A team with history is closed, never deleted: its messages are kept.
export const deleteMessageTeam = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const { db, staff } = await open(context);
    const row = asList(await db.MessageTeam.filter({ tenant_id: staff.tenant_id, id: data.id }, { limit: 1 }))[0];
    if (!row) throw notFound("Team");
    if (await db.Conversation.count({ team_id: row.id })) refuse("This team has messages, so it cannot be deleted. Close it to patients instead.");
    await db.MessageTeam.delete(row.id);
    forget(`message-teams:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "MessageTeam", resourceId: row.id, detail: `Message team deleted: ${row.name}` });
    return { ok: true };
  });
