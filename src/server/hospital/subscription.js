import "server-only";
// The subscription engine: the module catalogue, the plan builder, facility
// grants, invoices and the two paths that activate service (a verified payment
// or a platform override). Every entry point authorises first.
//
// The payment provider module is loaded inside the handlers only, so no
// server-only code can reach the browser bundle.

import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { PLATFORM_TENANT, asList, authorize, writeAudit } from "@/server/hospital/access";
import {
  MODULES,
  deriveStatus,
  ensurePlanSeed,
  loadRegistry,
  resolveEntitlement,
} from "@/lib/hospital/entitlement";
import { expandModules, validateSelection } from "@/lib/hospital/modules";
import { subscriptionQuote } from "@/lib/hospital/subscriptionQuote";

const DAY = 86_400_000;
const platform = (db, user, action) =>
  authorize(db, user, { action, tenantId: PLATFORM_TENANT });

async function currentSub(db, tenantId) {
  const rows = asList(
    await db.Subscription.filter(
      { tenant_id: tenantId },
      { sort: "-created_date", limit: 1 },
    ),
  );
  return rows[0] || null;
}

const money = (kobo) => Math.max(0, Math.round(Number(kobo) || 0));

// ---------------------------------------------------------------------------
// Module catalogue
// ---------------------------------------------------------------------------

export const listModules = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const registry = await loadRegistry(db);
    const plans = asList(await db.Plan.list({ sort: "sort_order", limit: 50 }));
    const usage = registry.map((m) => ({
      code: m.code,
      plans: plans.filter((p) => (p.modules || []).includes(m.code)).length,
    }));
    return { items: registry, usage };
  });

export const saveModule = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      code: z
        .string()
        .min(2)
        .max(30)
        .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, digits and underscores."),
      name: z.string().min(2).max(80),
      category: z.enum(["clinical", "diagnostic", "finance", "privacy", "administration"]),
      description: z.string().max(240).optional(),
      version: z.string().max(20).optional(),
      dependencies: z.array(z.string().max(30)).max(12),
      status: z.enum(["active", "retired"]),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "module.enable");
    const registry = await loadRegistry(db);
    const known = new Set(registry.map((m) => m.code));

    if (data.dependencies.includes(data.code)) {
      throw Object.assign(new Error("A module cannot depend on itself."), { status: 400 });
    }
    for (const dep of data.dependencies) {
      if (!known.has(dep)) {
        throw Object.assign(
          new Error(`"${dep}" is not a known module, so it cannot be a dependency.`),
          { status: 400 },
        );
      }
    }

    // Walk the graph the new edges would create and refuse a cycle.
    const edges = new Map(registry.map((m) => [m.code, m.dependencies || []]));
    edges.set(data.code, data.dependencies);
    const seen = new Set();
    const walk = (code, trail) => {
      if (trail.includes(code)) return true;
      if (seen.has(code)) return false;
      seen.add(code);
      for (const dep of edges.get(code) || []) {
        if (walk(dep, [...trail, code])) return true;
      }
      return false;
    };
    if (walk(data.code, [])) {
      throw Object.assign(
        new Error("That dependency chain loops back on itself. Choose different dependencies."),
        { status: 400 },
      );
    }

    const existing = registry.find((m) => m.code === data.code && m.id) || null;
    const payload = {
      code: data.code,
      name: data.name.trim(),
      category: data.category,
      description: data.description || "",
      version: data.version || "1.0",
      dependencies: data.dependencies,
      status: data.status,
      sort_order: existing?.sort_order ?? 90,
    };
    const saved = existing
      ? await db.Module.update(existing.id, payload)
      : await db.Module.create({ ...payload, is_core: false });

    await writeAudit(db, actor, {
      action: "settings_update",
      resourceType: "Module",
      resourceId: saved.id,
      detail: `Module "${saved.name}" ${existing ? "updated" : "created"}${data.dependencies.length ? `; requires ${data.dependencies.join(", ")}` : ""}`,
    });

    return saved;
  });

// ---------------------------------------------------------------------------
// Plan catalogue
// ---------------------------------------------------------------------------

export const listPlans = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");
    await ensurePlanSeed(db);

    const plans = asList(await db.Plan.list({ sort: "sort_order", limit: 50 }));
    const registry = await loadRegistry(db);
    return { items: plans, modules: MODULES, registry };
  });

export const savePlan = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      key: z.string().min(2).max(40),
      name: z.string().min(2).max(80),
      description: z.string().max(240).optional(),
      price_kobo: z.number().min(0).max(100_000_000_000),
      billing_period: z.enum(["monthly", "annual"]),
      max_branches: z.number().min(1).max(500),
      max_staff: z.number().min(1).max(5000),
      modules: z.array(z.string().max(30)).max(20),
      module_prices: z.record(z.string(), z.number().min(0)).optional(),
      grace_days: z.number().min(0).max(90),
      dunning_days: z.number().min(0).max(30),
      is_active: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "module.enable");

    const registry = await loadRegistry(db);
    const check = validateSelection(data.modules, registry);
    if (!check.ok) {
      throw Object.assign(new Error(check.problems[0]), { status: 400 });
    }

    const existing =
      asList(await db.Plan.filter({ key: data.key }, { limit: 1 }))[0] || null;
    const payload = {
      key: data.key,
      name: data.name.trim(),
      description: data.description || "",
      price_kobo: money(data.price_kobo),
      billing_period: data.billing_period,
      max_branches: Math.round(data.max_branches),
      max_staff: Math.round(data.max_staff),
      modules: data.modules,
      module_prices: data.module_prices || {},
      grace_days: Math.round(data.grace_days),
      dunning_days: Math.round(data.dunning_days),
      is_active: data.is_active,
    };

    const saved = existing
      ? await db.Plan.update(existing.id, payload)
      : await db.Plan.create({
          ...payload,
          tier: "custom",
          currency: "NGN",
          trial_days: 30,
          vat_percent: 7.5,
          sort_order: 90,
        });

    await writeAudit(db, actor, {
      action: "settings_update",
      resourceType: "Plan",
      resourceId: saved.id,
      detail: `Plan "${saved.name}" updated: ${saved.modules.length} modules, ${saved.max_branches} branches, ${saved.max_staff} staff, ${saved.grace_days}-day grace`,
    });

    return saved;
  });

// ---------------------------------------------------------------------------
// Facility subscription
// ---------------------------------------------------------------------------

export const assignPlan = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tenantId: z.string().min(1),
      planKey: z.string().min(2).max(40),
      months: z.number().min(1).max(36),
      addOnModules: z.array(z.string().max(30)).max(20).optional(),
      notes: z.string().max(240).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "subscription.change");
    await ensurePlanSeed(db);

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const plan = asList(await db.Plan.filter({ key: data.planKey }, { limit: 1 }))[0];
    if (!plan) throw Object.assign(new Error("Plan not found."), { status: 404 });

    const registry = await loadRegistry(db);
    const addOns = data.addOnModules || [];
    const check = validateSelection([...(plan.modules || []), ...addOns], registry);
    if (!check.ok) throw Object.assign(new Error(check.problems[0]), { status: 400 });

    const now = new Date();
    const end = new Date(now.getTime() + data.months * 30 * DAY);
    const dunningDays = plan.dunning_days ?? 3;
    const graceDays = plan.grace_days ?? 14;

    const patch = {
      plan_key: plan.key,
      status: "active",
      started_at: now.toISOString(),
      current_period_start: now.toISOString(),
      current_period_end: end.toISOString(),
      dunning_until: new Date(end.getTime() + dunningDays * DAY).toISOString(),
      grace_until: new Date(end.getTime() + (dunningDays + graceDays) * DAY).toISOString(),
      trial_until: "",
      add_on_modules: addOns,
      price_kobo: plan.price_kobo || 0,
      currency: plan.currency || "NGN",
      override_note: data.notes || "",
      notes: data.notes || "",
      cancelled_at: "",
      cancel_reason: "",
      updated_by_id: context.user.id,
      updated_by_name: actor.staff.full_name,
      updated_at: now.toISOString(),
    };

    const sub = await currentSub(db, tenant.id);
    const saved = sub
      ? await db.Subscription.update(sub.id, patch)
      : await db.Subscription.create({ tenant_id: tenant.id, ...patch });

    // The plan and its add-ons are the source of truth for entitlement. The
    // facility's own module list is only a fallback for an unmanaged facility, so
    // it is rewritten to match rather than left to disagree.
    await db.Tenant.update(tenant.id, {
      modules: expandModules([...(plan.modules || []), ...addOns]),
    });

    await writeAudit(db, actor, {
      action: "update",
      tenantId: tenant.id,
      resourceType: "Subscription",
      resourceId: saved.id,
      detail: `${tenant.name} moved to ${plan.name} for ${data.months} month${data.months === 1 ? "" : "s"}${addOns.length ? ` with ${addOns.join(", ")}` : ""}`,
    });

    return saved;
  });

export const grantModules = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tenantId: z.string().min(1),
      modules: z.array(z.string().max(30)).max(20),
      note: z.string().max(240).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "module.enable");

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const sub = await currentSub(db, tenant.id);
    if (!sub) {
      throw Object.assign(
        new Error("Assign a plan before granting extra modules."),
        { status: 400 },
      );
    }
    const plan = asList(
      await db.Plan.filter({ key: sub.plan_key }, { limit: 1 }),
    )[0];

    const registry = await loadRegistry(db);
    const check = validateSelection([...(plan?.modules || []), ...data.modules], registry);
    if (!check.ok) throw Object.assign(new Error(check.problems[0]), { status: 400 });

    // Granting a module never deletes a record; it only widens access.
    const saved = await db.Subscription.update(sub.id, {
      add_on_modules: data.modules,
      override_note: data.note || "",
      updated_by_id: context.user.id,
      updated_by_name: actor.staff.full_name,
      updated_at: new Date().toISOString(),
    });

    await db.Tenant.update(tenant.id, {
      modules: expandModules([...(plan?.modules || []), ...data.modules]),
    });

    await writeAudit(db, actor, {
      action: "settings_update",
      tenantId: tenant.id,
      resourceType: "Subscription",
      resourceId: saved.id,
      detail: `Extra modules for ${tenant.name}: ${data.modules.length ? data.modules.join(", ") : "none"}${data.note ? ` (${data.note})` : ""}. No records were removed.`,
    });

    return saved;
  });

export const setSubscriptionStatus = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tenantId: z.string().min(1),
      status: z.enum(["active", "suspended", "restricted", "cancelled"]),
      reason: z.string().max(240).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { actor } = await platform(db, context.user, "subscription.change");

    const tenant = await db.Tenant.get(data.tenantId).catch(() => null);
    if (!tenant) throw Object.assign(new Error("Facility not found."), { status: 404 });

    const sub = await currentSub(db, tenant.id);
    if (!sub) {
      throw Object.assign(new Error("This facility has no subscription to change."), {
        status: 400,
      });
    }

    const now = new Date();
    const patch = {
      status: data.status,
      updated_by_id: context.user.id,
      updated_by_name: actor.staff.full_name,
      updated_at: now.toISOString(),
    };

    // Reactivating a lapsed subscription gives it a fresh period; otherwise the
    // clock would expire it again on the very next request.
    if (data.status === "active") {
      const ended =
        sub.current_period_end && new Date(sub.current_period_end).getTime() < now.getTime();
      if (ended || deriveStatus(sub) === "restricted") {
        const plan = asList(
          await db.Plan.filter({ key: sub.plan_key }, { limit: 1 }),
        )[0];
        const dunningDays = plan?.dunning_days ?? 3;
        const graceDays = plan?.grace_days ?? 14;
        const end = new Date(now.getTime() + 30 * DAY);
        patch.current_period_start = now.toISOString();
        patch.current_period_end = end.toISOString();
        patch.dunning_until = new Date(end.getTime() + dunningDays * DAY).toISOString();
        patch.grace_until = new Date(
          end.getTime() + (dunningDays + graceDays) * DAY,
        ).toISOString();
        patch.trial_until = "";
      }
    }
    if (data.status === "cancelled") {
      patch.cancelled_at = now.toISOString();
      patch.cancel_reason = data.reason || "Cancelled by the platform operator";
    }
    if (data.reason) patch.notes = data.reason;

    const saved = await db.Subscription.update(sub.id, patch);

    const auditAction =
      data.status === "active"
        ? "reactivate"
        : data.status === "suspended"
          ? "suspend"
          : data.status === "cancelled"
            ? "close"
            : "update";

    await writeAudit(db, actor, {
      action: auditAction,
      tenantId: tenant.id,
      resourceType: "Subscription",
      resourceId: saved.id,
      detail: `${tenant.name} subscription set to ${data.status}${data.reason ? `: ${data.reason}` : ""}`,
    });

    return saved;
  });

// ---------------------------------------------------------------------------
// Facility-side view
// ---------------------------------------------------------------------------

export const getEntitlement = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { tenant } = await authorize(db, context.user, { action: "tenant.configure" });
    if (!tenant) {
      throw Object.assign(new Error("This account is not attached to a facility."), {
        status: 400,
      });
    }

    const { paystackConfigured } = await import("@/server/hospital/payments");
    const entitlement = await resolveEntitlement(db, tenant);
    const [branches, staff, invoices, sub] = await Promise.all([
      db.Branch.count({ tenant_id: tenant.id }),
      db.StaffProfile.count({ tenant_id: tenant.id }),
      db.PlatformInvoice.filter(
        { tenant_id: tenant.id },
        { sort: "-created_date", limit: 12 },
      ),
      currentSub(db, tenant.id),
    ]);

    let plan = null;
    if (entitlement.planKey) {
      const row = asList(await db.Plan.filter({ key: entitlement.planKey }, { limit: 1 }))[0];
      if (row) {
        plan = {
          key: row.key,
          name: row.name,
          description: row.description || "",
          price_kobo: row.price_kobo || 0,
          currency: row.currency || "NGN",
          billing_period: row.billing_period || "monthly",
          modules: row.modules || [],
          module_prices: row.module_prices || {},
          max_branches: row.max_branches ?? null,
          max_staff: row.max_staff ?? null,
          vat_percent: row.vat_percent ?? 7.5,
        };
      }
    }

    return {
      ...entitlement,
      plan,
      addOns: sub?.add_on_modules || [],
      usage: { branches, staff },
      invoices: asList(invoices),
      paymentsReady: paystackConfigured(),
      facility: { id: tenant.id, name: tenant.name, status: tenant.status },
    };
  });

// ---------------------------------------------------------------------------
// Paying online
// ---------------------------------------------------------------------------

export const startSubscriptionCheckout = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      months: z.number().int().min(1).max(12),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { tenant } = await authorize(db, context.user, { action: "tenant.configure" });
    if (!tenant) {
      throw Object.assign(new Error("This account is not attached to a facility."), {
        status: 400,
      });
    }

    const pay = await import("@/server/hospital/payments");
    const entitlement = await resolveEntitlement(db, tenant);
    const plan = asList(
      await db.Plan.filter({ key: entitlement.planKey || "professional" }, { limit: 1 }),
    )[0];
    if (!plan) {
      throw Object.assign(new Error("This facility has no plan to renew."), { status: 400 });
    }

    const { months } = data;
    const sub = await currentSub(db, tenant.id);
    // The amount is worked out here, from the plan, never taken from the browser.
    const quote = subscriptionQuote(plan, sub?.add_on_modules || [], months);
    if (quote.total_kobo < 10_000) {
      throw Object.assign(new Error("There is nothing to pay for this plan."), { status: 400 });
    }

    const count = await db.PlatformInvoice.count({ tenant_id: tenant.id });
    const now = new Date();
    const periodEnd = new Date(now.getTime() + months * 30 * DAY);
    const ref = pay.reference("HOS");

    const invoice = await db.PlatformInvoice.create({
      tenant_id: tenant.id,
      invoice_number: `INV-${now.toISOString().slice(0, 7).replace("-", "")}-${String(count + 1).padStart(3, "0")}`,
      plan_key: plan.key,
      description: `${plan.name} subscription, ${months} month${months === 1 ? "" : "s"}`,
      months,
      period_start: now.toISOString(),
      period_end: periodEnd.toISOString(),
      lines: quote.lines,
      amount_kobo: quote.amount_kobo,
      vat_kobo: quote.vat_kobo,
      total_kobo: quote.total_kobo,
      price_kobo: quote.price_kobo,
      payer_email: context.user.email,
      currency: plan.currency || "NGN",
      status: "open",
      issued_at: now.toISOString(),
      due_at: periodEnd.toISOString(),
      payment_reference: ref,
      provider: "paystack",
      issued_by_name: context.user.full_name || context.user.email,
    });

    try {
      const init = await pay.initializeTransaction({
        email: tenant.contact_email || context.user.email,
        amountKobo: quote.total_kobo,
        ref,
        metadata: {
          tenant_id: tenant.id,
          plan_key: plan.key,
          months,
          invoice_id: invoice.id,
          invoice_number: invoice.invoice_number,
        },
      });
      // Earlier attempts that were never paid. If one is paid after all, it still counts.
      await db.PlatformInvoice.updateMany({ tenant_id: tenant.id, status: "open", id: { $ne: invoice.id } }, { $set: { status: "void" } });
      return { authorizationUrl: init.authorizationUrl, reference: init.reference, total: quote.total_kobo };
    } catch (error) {
      await db.PlatformInvoice.update(invoice.id, { status: "void" }).catch(() => {});
      throw error;
    }
  });

// Called on return from the provider. The reference is verified server-to-server
// against Paystack; a query string saying "success" proves nothing on its own.
export const confirmSubscriptionPayment = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ reference: z.string().min(4).max(120) }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { tenant } = await authorize(db, context.user, { action: "tenant.configure" });
    if (!tenant) {
      throw Object.assign(new Error("This account is not attached to a facility."), {
        status: 400,
      });
    }

    const pay = await import("@/server/hospital/payments");
    const invoice = asList(await db.PlatformInvoice.filter({ payment_reference: data.reference, tenant_id: tenant.id }, { limit: 1 }))[0];
    if (!invoice) throw Object.assign(new Error("We cannot find that payment for this facility."), { status: 404 });
    if (invoice.status === "paid") return { activated: false, duplicate: true };
    const charge = await pay.verifyTransaction(data.reference);

    if (charge?.status !== "success") {
      return { activated: false, reason: "The payment is not complete yet." };
    }

    const result = await pay.activateFromCharge(db, charge, { source: "verify" });
    return { activated: !!result.activated, duplicate: !!result.duplicate, reason: result.busy ? "We are recording your payment. Refresh this page in a minute." : result.reason ? "The payment does not match the invoice. Contact support with your reference." : "" };
  });

// ---------------------------------------------------------------------------
// Platform commercial view — no patient data
// ---------------------------------------------------------------------------

export const subscriptionMetrics = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const [subs, plans, tenants] = await Promise.all([
      db.Subscription.list({ sort: "-created_date", limit: 500 }),
      db.Plan.list({ sort: "sort_order", limit: 50 }),
      db.Tenant.list({ sort: "name", limit: 500 }),
    ]);

    const subList = asList(subs);
    const planMap = new Map(asList(plans).map((p) => [p.key, p]));
    const latest = new Map();
    for (const sub of subList) if (!latest.has(sub.tenant_id)) latest.set(sub.tenant_id, sub);

    const now = Date.now();
    let mrr = 0;
    let paying = 0;
    let restricted = 0;
    for (const sub of latest.values()) {
      const status = deriveStatus(sub, now);
      if (status === "restricted" || status === "suspended" || status === "cancelled") {
        restricted += 1;
        continue;
      }
      if (status === "trialing") continue;
      const plan = planMap.get(sub.plan_key);
      const amount = Number(sub.price_kobo || plan?.price_kobo || 0);
      mrr += plan?.billing_period === "annual" ? Math.round(amount / 12) : amount;
      paying += 1;
    }

    const churnCutoff = now - 30 * DAY;
    const churned = subList.filter(
      (s) =>
        s.status === "cancelled" &&
        s.cancelled_at &&
        new Date(s.cancelled_at).getTime() >= churnCutoff,
    ).length;

    return {
      mrr,
      arr: mrr * 12,
      paying,
      restricted,
      churned,
      facilities: asList(tenants).length,
      trialing: [...latest.values()].filter((s) => deriveStatus(s, now) === "trialing").length,
    };
  });

export const listPaymentEvents = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    await platform(db, context.user, "tenant.read");

    const events = asList(
      await db.PaymentEvent.list({ sort: "-created_date", limit: 20 }),
    );
    return {
      items: events.map((e) => ({
        id: e.id,
        provider: e.provider,
        source: e.source,
        reference: e.reference,
        outcome: e.outcome,
        signature_valid: !!e.signature_valid,
        amount_kobo: e.amount_kobo || 0,
        detail: e.detail || "",
        received_at: e.received_at || e.created_date,
      })),
    };
  });