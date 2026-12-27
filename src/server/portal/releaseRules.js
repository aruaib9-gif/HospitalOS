import "server-only";
// Staff side: which tests are released how, who is told when one waits too
// long, and the approved explanations patients read.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { AccessError, asList, authorize, writeAudit } from "@/server/hospital/access";
import { forget } from "@/server/hospital/cache";
import { isDoctor } from "@/server/portal/desk";
import { nowIso } from "@/server/portal/portal";
import { releaseSetting } from "@/server/portal/release";
import { categoryOf, isSensitiveName, lockedToClinician, ruleKey } from "@/lib/portal/releaseCore";
import { STARTER_EXPLANATIONS } from "@/lib/portal/starterExplanations";

async function catalogue(db, tenantId) {
  const [tests, scans] = await Promise.all([
    db.LabTest.filter({ tenant_id: tenantId, is_active: true }, { sort: "sort_order", limit: 500 }),
    db.ImagingProcedure.filter({ tenant_id: tenantId, is_active: true }, { sort: "sort_order", limit: 500 }),
  ]);
  return [...asList(tests).map((t) => ({ source: "lab", code: t.loinc_code, name: t.name })), ...asList(scans).map((p) => ({ source: "imaging", code: p.code, name: p.name }))].map((t) => ({ ...t, key: ruleKey(t.source, t.code) }));
}

export const getReleaseRules = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    forget(`release-setting:${staff.tenant_id}`);
    const [setting, tests, clinics, people] = await Promise.all([
      releaseSetting(db, staff.tenant_id),
      catalogue(db, staff.tenant_id),
      db.Clinic.filter({ tenant_id: staff.tenant_id, status: "active" }, { sort: "name", limit: 100 }),
      db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { sort: "full_name", limit: 500 }),
    ]);
    return {
      rules: { auto_hours: setting.auto_hours, remind_days: setting.remind_days, escalate_days: setting.escalate_days, images: setting.images },
      tests: tests.map((t) => ({ ...t, category: categoryOf(setting, t.source, t.code, t.name), sensitive: isSensitiveName(t.source, t.name), locked: lockedToClinician(t.name) })),
      heads: asList(clinics).map((c) => ({ department: c.name, user_id: setting.heads.find((h) => h.department === c.name)?.user_id || "" })),
      staff: asList(people).filter((p) => p.user_id).map((p) => ({ id: p.user_id, name: p.full_name })),
    };
  });

export const saveReleaseRules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      auto_hours: z.number().int().min(0).max(168),
      remind_days: z.number().int().min(1).max(60),
      escalate_days: z.number().int().min(2).max(90),
      images: z.boolean(),
      categories: z.array(z.object({ key: z.string().max(80), category: z.enum(["auto", "clinician", "never"]) })).max(1000),
      heads: z.array(z.object({ department: z.string().max(120), user_id: z.string().max(60) })).max(100),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "portal.configure" });
    if (data.escalate_days <= data.remind_days) throw new AccessError("The head of department must be told after the clinician is reminded.", "REFUSED", 400);
    const [tests, people, rows] = await Promise.all([
      catalogue(db, staff.tenant_id),
      db.StaffProfile.filter({ tenant_id: staff.tenant_id, is_active: true }, { limit: 500 }),
      db.ReleaseSetting.filter({ tenant_id: staff.tenant_id }, { limit: 1 }),
    ]);
    const known = new Map(tests.map((t) => [t.key, t]));
    const names = new Map(asList(people).map((p) => [p.user_id, p.full_name]));
    if (data.categories.some((c) => !known.has(c.key)) || data.heads.some((h) => h.user_id && !names.has(h.user_id))) throw new AccessError("The list has changed. Refresh the page.", "REFUSED", 409);
    if (data.categories.some((c) => c.category === "auto" && lockedToClinician(known.get(c.key).name))) throw new AccessError("HIV results are always released by a clinician.", "REFUSED", 400);

    const fields = { ...data, heads: data.heads.filter((h) => h.user_id).map((h) => ({ ...h, name: names.get(h.user_id) })), updated_by_name: staff.full_name };
    const existing = asList(rows)[0];
    if (existing) await db.ReleaseSetting.update(existing.id, fields);
    else await db.ReleaseSetting.create({ tenant_id: staff.tenant_id, ...fields });
    forget(`release-setting:${staff.tenant_id}`);
    const eased = data.categories.filter((c) => c.category === "auto" && isSensitiveName(known.get(c.key).source, known.get(c.key).name)).map((c) => known.get(c.key).name);
    await writeAudit(db, staff, { action: "settings_update", resourceType: "ReleaseSetting", purpose: "patient portal", detail: `Result release rules saved: delay ${data.auto_hours} h, remind ${data.remind_days} d, escalate ${data.escalate_days} d${eased.length ? `. Sensitive tests made automatic: ${eased.join(", ")}` : ""}` });
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Explanations
// ---------------------------------------------------------------------------

async function authorizeDoctor(db, user) {
  const { staff } = await authorize(db, user, { action: "note.sign" });
  if (!isDoctor(staff)) throw new AccessError("A doctor approves what patients read about their tests.", "ROLE_DENIED");
  return staff;
}

export const getExplanations = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const staff = await authorizeDoctor(db, context.user);
    const [tests, rows] = await Promise.all([catalogue(db, staff.tenant_id), db.TestExplanation.filter({ tenant_id: staff.tenant_id }, { limit: 1000 })]);
    const saved = new Map(asList(rows).map((r) => [r.key, r]));
    return {
      items: tests.map((t) => {
        const row = saved.get(t.key);
        const { what = "", high = "", low = "" } = row || STARTER_EXPLANATIONS[t.key] || {};
        return { key: t.key, source: t.source, name: t.name, what, high, low, approved: row?.status === "approved", by: row?.approved_by_name || "", at: row?.approved_at || "" };
      }),
    };
  });

const text = z.string().trim().max(400);

export const saveExplanation = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ key: z.string().max(80), approve: z.boolean(), what: text, high: text, low: text }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const staff = await authorizeDoctor(db, context.user);
    const test = (await catalogue(db, staff.tenant_id)).find((t) => t.key === data.key);
    if (!test) throw new AccessError("That test is no longer in the list.", "REFUSED", 409);
    if (data.approve && data.what.length < 10) throw new AccessError("Say what the test looks at.", "REFUSED", 400);
    const { key, approve, ...words } = data;
    const fields = { ...words, status: approve ? "approved" : "withdrawn", approved_by_id: staff.user_id, approved_by_name: staff.full_name, approved_at: nowIso() };
    const existing = asList(await db.TestExplanation.filter({ tenant_id: staff.tenant_id, key }, { limit: 1 }))[0];
    if (existing) await db.TestExplanation.update(existing.id, fields);
    else await db.TestExplanation.create({ tenant_id: staff.tenant_id, key, ...fields });
    forget(`explanations:${staff.tenant_id}`);
    await writeAudit(db, staff, { action: approve ? "approve" : "update", resourceType: "TestExplanation", resourceId: key, purpose: "patient portal", detail: approve ? `Explanation approved for patients: ${test.name}. "${words.what}"`.slice(0, 500) : `Explanation taken off the portal: ${test.name}` });
    return { ok: true };
  });
