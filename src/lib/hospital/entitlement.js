// Module entitlement: which modules a facility has bought, and whether the
// subscription still allows new activity.
//
// Imported by the authorisation gate, so it must not import access.server.js.
// One rule governs every status: a lapsed subscription blocks NEW operations and
// never hides history from authorised staff.
//
// Lifecycle: trialing -> active -> past_due -> grace -> restricted -> active.
// The stored status is the operator's intent; the clock decides the truth.

import { MODULES, MODULE_SEED, expandModules } from "@/lib/hospital/modules";

export { MODULES };

const asList = (res) => (Array.isArray(res) ? res : res?.items || []);
const DAY = 86_400_000;

export const MODULE_LABELS = Object.fromEntries(MODULE_SEED.map((m) => [m.code, m.name]));

export const moduleLabel = (code) => MODULE_LABELS[code] || code;

// Reads, exports and break-glass keep working when a subscription lapses.
const READ_ONLY_ACTIONS = new Set([
  "patient.read",
  "patient.read_demographics",
  "patient.read_restricted",
  "opd.view",
  "flow.board",
  "flow.report",
  "emr.view",
  "lab.view",
  "imaging.view",
  "pharmacy.view",
  "records.view",
  "billing.view",
  "audit.read",
  "audit.export",
  "patient_data.export",
  "breakglass.invoke",
  "breakglass.review",
  // Patients still write in, and data requests still have a legal deadline.
  "message.handle",
  "complaint.manage",
  "datarequest.manage",
]);

// Safety: software must never turn a patient away. In restricted state a
// facility can still register and triage a walk-in and record their vitals,
// because that is the difference between a billing problem and a death.
const EMERGENCY_ACTIONS = new Set(["patient.register", "encounter.create", "vitals.record"]);

export const isReadAction = (action) => READ_ONLY_ACTIONS.has(action);

export const isEmergencyAction = (action) => EMERGENCY_ACTIONS.has(action);

// Placeholder commercial terms. The platform operator edits these in the plan
// catalogue; nothing in the product depends on the numbers themselves.
export const PLANS_SEED = [
  {
    key: "starter",
    name: "Starter",
    description: "A single-site clinic: registration, outpatient care and the clinical record.",
    tier: "starter",
    price_kobo: 12_000_000,
    currency: "NGN",
    billing_period: "monthly",
    modules: ["records", "opd", "emr", "audit"],
    module_prices: { lab: 4_000_000, radiology: 4_500_000, pharmacy: 3_000_000, billing: 3_500_000, claims: 2_500_000 },
    max_branches: 1,
    max_staff: 15,
    trial_days: 30,
    grace_days: 14,
    dunning_days: 3,
    vat_percent: 7.5,
    sort_order: 10,
  },
  {
    key: "professional",
    name: "Professional",
    description: "A hospital running its own laboratory and pharmacy alongside outpatient care.",
    tier: "professional",
    price_kobo: 35_000_000,
    currency: "NGN",
    billing_period: "monthly",
    modules: ["records", "opd", "emr", "lab", "pharmacy", "audit"],
    module_prices: { radiology: 4_500_000, billing: 3_500_000, claims: 2_500_000 },
    max_branches: 3,
    max_staff: 60,
    trial_days: 30,
    grace_days: 14,
    dunning_days: 3,
    vat_percent: 7.5,
    sort_order: 20,
  },
  {
    key: "enterprise",
    name: "Enterprise",
    description: "Multi-site groups with billing, deposits and HMO claims.",
    tier: "enterprise",
    price_kobo: 90_000_000,
    currency: "NGN",
    billing_period: "monthly",
    modules: ["records", "opd", "emr", "lab", "radiology", "pharmacy", "audit", "billing", "claims"],
    module_prices: {},
    max_branches: 10,
    max_staff: 250,
    trial_days: 30,
    grace_days: 14,
    dunning_days: 3,
    vat_percent: 7.5,
    sort_order: 30,
  },
];

export async function ensurePlanSeed(db) {
  const existing = asList(await db.Plan.list({ limit: 1 }));
  if (existing.length) return { seeded: false };
  await db.Plan.bulkCreate(PLANS_SEED.map((p) => ({ ...p, is_active: true })));
  return { seeded: true };
}

// The registry is data, but the shipped dependency graph lives in code so the
// gate never needs an extra read on the hot path. Rows are created once.
export async function ensureModuleSeed(db) {
  const existing = asList(await db.Module.list({ limit: 200 }));
  const have = new Set(existing.map((m) => m.code));
  const missing = MODULE_SEED.filter((m) => !have.has(m.code));
  if (missing.length) {
    await db.Module.bulkCreate(missing.map((m) => ({ ...m, status: "active" })));
  }
  return { created: missing.length };
}

export async function loadRegistry(db) {
  try {
    await ensureModuleSeed(db);
    const rows = asList(await db.Module.list({ sort: "sort_order", limit: 200 }));
    if (rows.length) return rows.map((m) => ({ ...m, code: m.code || m.key }));
  } catch {
    // fall through to the compiled seed
  }
  return MODULE_SEED.map((m) => ({ ...m, status: "active" }));
}

export const DAY_MS = DAY;

// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------

export function deriveStatus(sub, now = Date.now()) {
  const at = (iso) => (iso ? new Date(iso).getTime() : 0);
  const trialEnd = at(sub?.trial_until);
  const periodEnd = at(sub?.current_period_end);
  const dunningEnd = at(sub?.dunning_until);
  const graceEnd = at(sub?.grace_until);

  const afterPeriod = (end) => {
    if (dunningEnd && now <= dunningEnd) return "past_due";
    if (graceEnd && now <= graceEnd) return "grace";
    return "restricted";
  };

  const status = sub?.status || "trialing";
  if (status === "expired") return "restricted";
  if (status === "trialing" && trialEnd && now > trialEnd) return afterPeriod(trialEnd);
  if ((status === "active" || status === "past_due") && periodEnd && now > periodEnd) {
    return afterPeriod(periodEnd);
  }
  if (status === "grace" && graceEnd && now > graceEnd) return "restricted";
  if (status === "restricted" || status === "suspended" || status === "cancelled") return status;
  if (status === "grace" && !graceEnd) return "restricted";
  return status;
}

const MESSAGES = {
  trialing: "",
  active: "",
  past_due:
    "This facility's payment is overdue. Everything still works, but the subscription will enter its grace period shortly.",
  grace:
    "This facility's subscription has lapsed and is inside its grace period. Renew it to avoid a block on new clinical activity.",
  restricted:
    "This facility's subscription has lapsed. Clinical history stays readable and emergency registration and triage stay open, but no new chargeable work can be started.",
  suspended:
    "This facility's subscription is suspended. New clinical activity is blocked; existing records remain available to authorised staff.",
  cancelled:
    "This facility's subscription has been cancelled. Clinical history remains available; new chargeable work is blocked.",
};

// Full access: everything, including new chargeable work.
export const ALLOWS_WRITES = ["trialing", "active", "past_due", "grace"];

export async function resolveEntitlement(db, tenant) {
  const unmanaged = {
    managed: false,
    status: "unmanaged",
    planKey: "",
    planName: "",
    modules: (tenant?.modules || []).slice(),
    allowsWrites: true,
    readOnly: false,
    daysRemaining: null,
    periodEnd: "",
    graceEndsAt: "",
    message: "",
    limits: { branches: null, staff: null },
  };
  if (!tenant) return unmanaged;

  let sub = null;
  try {
    sub = asList(
      await db.Subscription.filter(
        { tenant_id: tenant.id },
        { sort: "-created_date", limit: 1 },
      ),
    )[0];
  } catch {
    sub = null;
  }
  if (!sub) return unmanaged;

  let plan = null;
  try {
    plan = asList(await db.Plan.filter({ key: sub.plan_key }, { limit: 1 }))[0] || null;
  } catch {
    plan = null;
  }

  const now = Date.now();
  const status = deriveStatus(sub, now);
  // Dependencies are expanded so a grant can never leave a module without the
  // record it depends on.
  const modules = expandModules([
    ...(plan?.modules || tenant.modules || []),
    ...(sub.add_on_modules || []),
  ]);
  const allowsWrites = ALLOWS_WRITES.includes(status);
  const endsAt =
    status === "trialing"
      ? sub.trial_until
        ? new Date(sub.trial_until).getTime()
        : 0
      : sub.current_period_end
        ? new Date(sub.current_period_end).getTime()
        : 0;

  return {
    managed: true,
    status,
    planKey: sub.plan_key,
    planName: plan?.name || sub.plan_key,
    modules,
    allowsWrites,
    readOnly: !allowsWrites,
    daysRemaining: endsAt ? Math.ceil((endsAt - now) / DAY) : null,
    periodEnd: status === "trialing" ? sub.trial_until || "" : sub.current_period_end || "",
    graceEndsAt: sub.grace_until || "",
    message: MESSAGES[status] || "",
    limits: { branches: plan?.max_branches ?? null, staff: plan?.max_staff ?? null },
  };
}