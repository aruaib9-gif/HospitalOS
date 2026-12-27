import "server-only";
// The one authorisation gate. Every server function passes through here.
//
// Evaluation order (never reordered):
//   1. authentication        — enforced by the requireUser middleware
//   2. tenant + staff state  — membership, activation, lockout, facility status
//   3. entitlement           — module in the facility's plan; a lapsed subscription
//                              blocks new activity but never hides history
//   4. role permission       — roles as data, resolved per branch assignment
//   5. record context        — branch / care relationship, then patient restriction
//
// A record belonging to another facility is reported as NOT FOUND, never as
// forbidden: "forbidden" confirms the record exists.
import { getRequest } from "@/server/action";
import {
  PERMISSION_CATALOG,
  ROLE_MAP,
  ROLE_SEED,
  roleLabel,
} from "@/lib/hospital/rbac";
import {
  isEmergencyAction,
  isReadAction,
  moduleLabel,
  resolveEntitlement,
} from "@/lib/hospital/entitlement";

import { cached } from "@/server/hospital/cache";

export const PLATFORM_TENANT = "PLATFORM";
export const BREAK_GLASS_MINUTES = 60;
export const LOCK_ATTEMPTS = 5;
export const LOCK_WINDOW_MINUTES = 15;
export const LOCK_MINUTES = 15;

export const ROLE_LABELS = Object.fromEntries(ROLE_SEED.map((r) => [r.key, r.name]));

// Roles that may document and prescribe. Deliberately narrower than "every
// clinical role": a laboratory scientist holds clinical access but does not
// write consultation notes.
export const CLINICAL_ROLES = ["doctor", "nurse"];

// Roles that can change other people's access, export records or approve money.
// Two-factor authentication is enforced for them from the first sign-in: there
// is no grace period, because the damage one stolen password could do is not
// limited to one patient.
export const MFA_MANDATORY_ROLES = new Set([
  "platform_super_admin",
  "platform_admin",
  "hospital_admin",
  "medical_director",
  "finance_manager",
  "hmo_officer",
]);

// The MFA gate. The platform holds the second factor and runs the challenge;
// this decides what a session may reach until enrolment has been attested.
// Returns null when nothing is withheld, otherwise the reason to refuse.
// It adds no reads: the tenant and the staff profile are already loaded.
export function mfaWithheld(tenant, actor, actions) {
  if (!tenant || !tenant.require_mfa) return null;
  if (actor.isPlatformAdmin) return null;
  if (actor.staff?.mfa_enrolled_at) return null;

  if (MFA_MANDATORY_ROLES.has(actor.staff?.staff_role)) {
    return "Your role requires two-factor authentication before it can open any record. Set it up under My security.";
  }

  const graceDays = tenant.mfa_grace_days ?? 7;
  const joined = new Date(actor.staff?.created_date || 0).getTime();
  const inGrace = Number.isFinite(joined) && Date.now() < joined + graceDays * 86_400_000;
  if (inGrace) {
    const clinical = actions.some(
      (a) => PERMISSION_CATALOG.find((p) => p.key === a)?.is_clinical,
    );
    if (!clinical) return null;
    return "Two-factor authentication must be set up before you can open patient records. Set it up under My security.";
  }

  return "Two-factor authentication must be set up to keep using this facility. Set it up under My security.";
}

// Actions still permitted while a facility is suspended.
const SUSPENDED_ALLOWED = new Set([
  "audit.read",
  "audit.export",
  "patient_data.export",
  "tenant.configure",
  "breakglass.review",
]);

// Coarse module gates used by the clinical modules built before this layer.
const MODULE_ACTIONS = {
  opd: { view: "opd.view", write: "opd.write" },
  emr: { view: "emr.view", write: "emr.write" },
  lab: { view: "lab.view", write: "lab.write" },
  radiology: { view: "imaging.view", write: "imaging.write" },
  pharmacy: { view: "pharmacy.view", write: "pharmacy.write" },
  records: { view: "records.view", write: "patient.register" },
  audit: { view: "audit.read", write: "audit.read" },
  billing: { view: "billing.view", write: "billing.write" },
};

export class AccessError extends Error {
  constructor(message, code = "FORBIDDEN", status = 403) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const notFound = (what = "Record") => new AccessError(`${what} not found.`, "NOT_FOUND", 404);

export const asList = (res) => (Array.isArray(res) ? res : res?.items || []);

export function requestMeta() {
  try {
    const req = getRequest();
    const h = req?.headers;
    return {
      ip: h?.get("cf-connecting-ip") || (h?.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown",
      agent: h?.get("user-agent") || "unknown",
    };
  } catch {
    return { ip: "unknown", agent: "unknown" };
  }
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export async function writeAudit(db, actorish, entry) {
  const staff = actorish?.staff || actorish;
  const meta = requestMeta();
  return db.AuditEvent.create({
    tenant_id: entry.tenantId || staff?.tenant_id || PLATFORM_TENANT,
    branch_id: entry.branchId || staff?.branch_id || "",
    actor_id: staff?.user_id || "",
    actor_name: staff?.full_name || staff?.user_email || "Unknown",
    actor_email: staff?.user_email || "",
    actor_role: staff?.staff_role || "",
    action: entry.action,
    outcome: entry.outcome || "success",
    resource_type: entry.resourceType || "Unknown",
    resource_id: entry.resourceId || "",
    patient_id: entry.patientId || "",
    patient_mrn: entry.patientMrn || "",
    purpose: entry.purpose || "",
    detail: entry.detail || "",
    ip_address: meta.ip,
    user_agent: meta.agent,
    break_glass: !!entry.breakGlass,
  });
}

// A refused access still leaves a trace. Never lets an audit failure mask the
// refusal itself.
async function recordDenial(db, actor, resourceType, resourceId, detail, patient) {
  try {
    await writeAudit(db, actor, {
      action: "access_denied",
      outcome: "denied",
      resourceType,
      resourceId,
      patientId: patient?.id || "",
      patientMrn: patient?.mrn || "",
      purpose: "access attempt",
      detail,
    });
  } catch {
    // The refusal is still raised below.
  }
}

// A record in another facility is reported as missing, and the attempt is
// audited. "Forbidden" would confirm the record exists.
export async function denyForeign(db, actorish, resourceType, resourceId) {
  const actor = actorish?.__actor || actorish;
  await recordDenial(db, actor, resourceType, resourceId, "Cross-facility record requested");
  throw notFound(resourceType);
}

// ---------------------------------------------------------------------------
// Role / permission resolution (roles are records; the seed is the fallback)
// ---------------------------------------------------------------------------

async function resolvePermissions(db, tenantId, roleKeys) {
  if (!roleKeys.length) return { permissions: new Set(), roles: [] };

  let rows = [];
  try {
    // Role definitions change rarely; who holds a role is still read every time.
    rows = await cached(`roles:${[...roleKeys].sort().join()}`, 30, async () =>
      asList(await db.Role.filter({ key: { $in: roleKeys } }, { limit: 20 })),
    );
  } catch {
    rows = [];
  }

  let overrides = [];
  try {
    overrides = await cached(`overrides:${tenantId}:${[...roleKeys].sort().join()}`, 30, async () =>
      asList(
        await db.RolePermission.filter(
          { tenant_id: tenantId, role_key: { $in: roleKeys } },
          { limit: 200 },
        ),
      ),
    );
  } catch {
    overrides = [];
  }

  const permissions = new Set();
  const roles = [];
  for (const key of roleKeys) {
    const row = rows.find((r) => r.key === key) || ROLE_MAP[key];
    if (!row) continue;
    roles.push({ key, name: row.name, scope: row.scope, is_clinical: !!row.is_clinical });
    // A system role follows the shipped matrix, so a permission added in a later
    // release reaches existing facilities without a data migration. Per-facility
    // changes are made with RolePermission overrides, applied just below.
    const seed = ROLE_MAP[key];
    const inherited = row.is_system && seed ? seed.permissions : [];
    for (const p of [...(row.permissions || []), ...inherited]) permissions.add(p);
  }
  for (const o of overrides) {
    if (o.allowed) permissions.add(o.permission_key);
    else permissions.delete(o.permission_key);
  }
  return { permissions, roles };
}

export async function ensureRbacSeed(db) {
  const existing = asList(await db.Role.list({ limit: 1 }));
  if (existing.length) return { seeded: false };

  await db.Permission.bulkCreate(
    PERMISSION_CATALOG.map((p) => ({
      key: p.key,
      label: p.label,
      group: p.group,
      module: p.module || "",
      description: p.label,
      is_clinical: !!p.is_clinical,
    })),
  );
  await db.Role.bulkCreate(
    ROLE_SEED.map((r) => ({
      key: r.key,
      name: r.name,
      description: r.description,
      scope: r.scope,
      is_system: true,
      is_clinical: !!r.is_clinical,
      rank: r.rank,
      permissions: r.permissions,
      status: "active",
    })),
  );
  return { seeded: true };
}

// ---------------------------------------------------------------------------
// Actor
// ---------------------------------------------------------------------------

// Records of the branches a person works in. Nobody limited = everything.
export const branchScope = (staff) => (staff.branchIds ? { branch_id: { $in: staff.branchIds } } : {});

// The same, plus records with no branch, which belong to every branch.
export const sharedScope = (staff) => (staff.branchIds ? { branch_id: { $in: [...staff.branchIds, ""] } } : {});

// Someone with access to all branches still works somewhere. When the facility
// has one branch it is that one, so nothing they create is left without a branch.
async function onlyBranch(db, tenantId) {
  const branches = await cached(`only-branch:${tenantId}`, 60, async () => asList(await db.Branch.filter({ tenant_id: tenantId, status: "active" }, { limit: 2 })).map((b) => b.id));
  return branches.length === 1 ? branches[0] : "";
}

function staffView(staff, primaryRole, assignments, branchIds) {
  return {
    id: staff.id,
    user_id: staff.user_id,
    tenant_id: staff.tenant_id,
    branch_id: staff.primary_branch_id || "",
    full_name: staff.full_name,
    user_email: staff.user_email,
    staff_role: primaryRole,
    role_label: roleLabel(primaryRole),
    department: "",
    licence_number: staff.licence_number || "",
    licence_expiry: staff.licence_expiry || "",
    professional_body: staff.professional_body || "",
    status: staff.status,
    is_active: !!staff.is_active,
    created_date: staff.created_date || "",
    mfa_enrolled_at: staff.mfa_enrolled_at || "",
    sessions_revoked_at: staff.sessions_revoked_at || "",
    assignments,
    branchIds,
  };
}

// First-run: with no staff profile anywhere, the first person to sign in becomes
// the platform super admin. They onboard facilities; they never see a chart.
async function bootstrapPlatformAdmin(db, user) {
  const any = asList(await db.StaffProfile.list({ limit: 1 }));
  if (any.length) return null;

  await ensureRbacSeed(db);

  const profile = await db.StaffProfile.create({
    tenant_id: PLATFORM_TENANT,
    user_id: user.id,
    user_email: user.email,
    full_name: user.full_name || user.email,
    status: "active",
    is_active: true,
    mfa_enrolled_at: new Date().toISOString(),
  });

  await db.UserRoleAssignment.create({
    tenant_id: PLATFORM_TENANT,
    staff_id: profile.id,
    user_id: user.id,
    role_key: "platform_super_admin",
    is_active: true,
    assigned_by_name: "System bootstrap",
    assigned_at: new Date().toISOString(),
  });

  await writeAudit(db, { ...profile, staff_role: "platform_super_admin" }, {
    action: "login_provision",
    resourceType: "StaffProfile",
    resourceId: profile.id,
    detail: "Platform super admin provisioned on first sign-in",
  });

  return profile;
}

// A pre-assigned profile (invited by email) is claimed on first sign-in.
async function claimInvite(db, user) {
  const email = (user.email || "").toLowerCase();
  if (!email) return null;
  const invites = asList(await db.StaffProfile.filter({ user_email: email }, { limit: 10 }));
  const pending = invites.find((p) => !p.user_id);
  if (!pending) return null;

  // A second factor set up before the profile was claimed counts as enrolment.
  const account = await db.User.get(user.id).catch(() => null);
  const claimed = await db.StaffProfile.update(pending.id, {
    user_id: user.id,
    status: "active",
    is_active: true,
    full_name: pending.full_name || user.full_name || email,
    last_sign_in_at: new Date().toISOString(),
    ...(account?.mfa_enabled ? { mfa_enrolled_at: account.mfa_enabled_at || new Date().toISOString() } : {}),
  });

  await writeAudit(db, claimed, {
    action: "login_provision",
    resourceType: "StaffProfile",
    resourceId: claimed.id,
    detail: "Pre-assigned staff role claimed on first sign-in",
  });

  return claimed;
}

export async function loadActor(db, user, opts = {}) {
  let profiles = asList(await db.StaffProfile.filter({ user_id: user.id }, { limit: 20 }));
  if (!profiles.length) {
    const claimed = await claimInvite(db, user);
    if (claimed) profiles = [claimed];
  }
  if (!profiles.length) {
    const boot = await bootstrapPlatformAdmin(db, user);
    if (boot) profiles = [boot];
  }
  if (!profiles.length) return null;

  let staff = null;
  if (opts.tenantId) staff = profiles.find((p) => p.tenant_id === opts.tenantId) || null;
  if (!staff) staff = profiles.find((p) => p.tenant_id !== PLATFORM_TENANT) || profiles[0];

  const isPlatform = staff.tenant_id === PLATFORM_TENANT;
  const tenant = isPlatform ? null : await db.Tenant.get(staff.tenant_id).catch(() => null);

  const assignments = asList(
    await db.UserRoleAssignment.filter(
      { staff_id: staff.id, is_active: true },
      { limit: 20 },
    ),
  ).filter((a) => {
    const now = Date.now();
    if (a.valid_from && new Date(a.valid_from).getTime() > now) return false;
    if (a.valid_to && new Date(a.valid_to).getTime() < now) return false;
    return true;
  });

  const roleKeys = [...new Set(assignments.map((a) => a.role_key))];
  const { permissions, roles } = await resolvePermissions(db, staff.tenant_id, roleKeys);

  // The platform role belongs to the person, not to whichever staff profile the
  // session resolved to. An operator who also works inside a facility must still
  // reach the console, so it is read from their platform profile and unioned in
  // for the console UI. Platform actions still re-authorise against that profile.
  const platformProfile = profiles.find((p) => p.tenant_id === PLATFORM_TENANT);
  const platformKeys = platformProfile
    ? [
        ...new Set(
          asList(
            await db.UserRoleAssignment.filter(
              { staff_id: platformProfile.id, is_active: true },
              { limit: 20 },
            ),
          )
            .filter((a) => {
              const now = Date.now();
              if (a.valid_from && new Date(a.valid_from).getTime() > now) return false;
              if (a.valid_to && new Date(a.valid_to).getTime() < now) return false;
              return true;
            })
            .map((a) => a.role_key),
        ),
      ]
    : [];
  const isPlatformAdmin =
    roleKeys.includes("platform_super_admin") || platformKeys.includes("platform_super_admin");
  if (isPlatformAdmin && !isPlatform) {
    const extra = await resolvePermissions(db, PLATFORM_TENANT, platformKeys);
    for (const perm of extra.permissions) permissions.add(perm);
  }

  const groupLevel = assignments.some((a) => !a.branch_id);
  const branchIds = groupLevel
    ? null
    : [...new Set(assignments.map((a) => a.branch_id).filter(Boolean))];

  const primary =
    roles.slice().sort((a, b) => (ROLE_MAP[a.key]?.rank ?? 99) - (ROLE_MAP[b.key]?.rank ?? 99))[0]?.key ||
    "";

  const staffOut = staffView(staff, primary, assignments, branchIds);
  if (!staffOut.branch_id && !isPlatform) staffOut.branch_id = branchIds?.[0] || (await onlyBranch(db, staff.tenant_id));

  const actor = {
    user,
    staff: staffOut,
    tenant,
    assignments,
    roles,
    permissions,
    branchIds,
    isPlatformAdmin,
    isHospitalAdmin: roleKeys.includes("hospital_admin"),
    tenantId: staff.tenant_id,
    profiles: profiles.map((p) => ({ tenant_id: p.tenant_id, staff_id: p.id, name: p.full_name })),
  };

  // The clinical modules receive `staff`; carrying the actor on it keeps their
  // calls unchanged while every check still runs through this file.
  Object.defineProperty(staffOut, "__actor", { value: actor, enumerable: false });
  return actor;
}

// ---------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------

function actionsFor(opts) {
  if (opts.actions) return opts.actions;
  if (opts.action) return [opts.action];
  if (opts.module) {
    const pair = MODULE_ACTIONS[opts.module] || MODULE_ACTIONS.opd;
    return [opts.write ? pair.write : pair.view];
  }
  throw new AccessError("No permission specified for this operation.", "BAD_REQUEST", 400);
}

// opts.live: for read-only screens that reload on every queue event. The caller's
// staff profile and roles may then be up to 15 seconds old, so a deactivated
// account loses such a screen within 15 seconds. Never use it for a write.
export async function authorize(db, user, opts = {}) {
  const load = () => loadActor(db, user, { tenantId: opts.tenantId });
  const actor = opts.live ? await cached(`actor:${user.id}`, 15, load, Boolean) : await load();
  if (!actor) {
    throw new AccessError(
      "Your account is not attached to a facility. Ask your facility administrator to invite you.",
      "NO_STAFF",
    );
  }

  const { staff, tenant } = actor;

  // Step 2 — staff and facility state.
  if (!staff.is_active || staff.status === "deactivated") {
    throw new AccessError("Your staff account has been deactivated.", "INACTIVE");
  }
  const lockedUntil = await currentLock(db, staff);
  if (lockedUntil) {
    throw new AccessError(
      "This account is locked after repeated failed sign-ins. Try again in a few minutes.",
      "LOCKED",
    );
  }
  if (tenant && tenant.status === "pending") {
    throw new AccessError("This facility has not been approved yet.", "TENANT_PENDING");
  }
  if (tenant && tenant.status === "closed") {
    throw new AccessError(
      "This facility is closed. Records are available for export only.",
      "TENANT_CLOSED",
    );
  }

  const actions = actionsFor(opts);

  if (tenant && tenant.status === "suspended") {
    const blocked = actions.find((a) => !SUSPENDED_ALLOWED.has(a));
    if (blocked) {
      throw new AccessError(
        "New clinical activity is blocked while this facility is suspended. Existing records remain available to authorised staff.",
        "SUBSCRIPTION_BLOCKED",
      );
    }
  }

  // "Unmanaged" is also what a failed read looks like, so it is never held.
  const entitlement = tenant
    ? await cached(`plan:${tenant.id}`, 30, () => resolveEntitlement(db, tenant), (e) => e.managed)
    : null;

  for (const action of actions) {
    // Step 3 — entitlement. Two separate questions: does the plan include the
    // module at all, and does the subscription still allow new activity.
    const perm = PERMISSION_CATALOG.find((p) => p.key === action);
    const moduleKey = perm?.module;
    if (tenant && entitlement && moduleKey && !entitlement.modules.includes(moduleKey)) {
      throw new AccessError(
        `This facility's plan does not include the ${moduleLabel(moduleKey)} module.`,
        "NOT_ENTITLED",
      );
    }
    // A lapsed subscription blocks new chargeable work, never a read, and never
    // registration or triage: software must not turn a patient away.
    const survivesLapse = isReadAction(action) || isEmergencyAction(action);
    if (tenant && entitlement && entitlement.readOnly && moduleKey && !survivesLapse) {
      throw new AccessError(entitlement.message, "SUBSCRIPTION_BLOCKED");
    }
    // Step 4 — role permission.
    if (!actor.permissions.has(action)) {
      throw new AccessError(
        `Your role (${roleLabel(staff.staff_role)}) cannot perform that action.`,
        "ROLE_DENIED",
      );
    }
  }

  // Step 4b — second factor. A session that has not attested MFA enrolment
  // reaches nothing that this facility's policy withholds from it.
  const withheld = mfaWithheld(tenant, actor, actions);
  if (withheld) throw new AccessError(withheld, "MFA_REQUIRED");

  // Step 5a — branch scope for an explicitly targeted branch.
  if (opts.branchId && actor.branchIds && !actor.branchIds.includes(opts.branchId)) {
    throw new AccessError("You are not assigned to that branch.", "BRANCH_DENIED");
  }

  return { staff, tenant, actor, entitlement };
}

async function currentLock(db, staff) {
  if (staff.locked_until && new Date(staff.locked_until).getTime() > Date.now()) {
    return staff.locked_until;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 5 — record context
// ---------------------------------------------------------------------------

async function caresForBranch(db, actor, patient) {
  if (!actor.branchIds) return true;
  if (patient.branch_id && actor.branchIds.includes(patient.branch_id)) return true;
  const rows = asList(
    await db.Encounter.filter(
      { tenant_id: patient.tenant_id, patient_id: patient.id, branch_id: { $in: actor.branchIds } },
      { limit: 1 },
    ),
  );
  return rows.length > 0;
}

export async function requirePatientAccess(db, actorish, patient) {
  const actor = actorish?.__actor || actorish;
  if (!patient) throw notFound("Patient record");
  if (!patient.restricted) return { breakGlass: false };

  const grants = asList(
    await db.BreakGlassEvent.filter(
      { tenant_id: patient.tenant_id, patient_id: patient.id, staff_id: actor.staff.id },
      { limit: 5 },
    ),
  );
  const active = grants.find(
    (g) => !g.revoked_at && new Date(g.expires_at).getTime() > Date.now(),
  );
  if (active) return { breakGlass: true, grant: active };

  await recordDenial(db, actor, "Patient", patient.id, "Restricted record opened without a break-glass grant", patient);
  throw new AccessError(
    "This record is restricted. Break-glass access requires a stated reason and is time-limited.",
    "RESTRICTED_RECORD",
  );
}

export async function loadPatient(db, actorish, patientId) {
  const actor = actorish?.__actor || actorish;
  let patient = null;
  try {
    patient = await db.Patient.get(patientId);
  } catch (error) {
    if (error?.status === 404) patient = null;
    else throw error;
  }
  if (!patient) throw notFound("Patient record");

  if (patient.tenant_id !== actor.staff.tenant_id) {
    await recordDenial(db, actor, "Patient", patientId, "Cross-facility record requested");
    throw notFound("Patient record");
  }
  if (!(await caresForBranch(db, actor, patient))) {
    await recordDenial(db, actor, "Patient", patientId, "Record outside the branches this user is assigned to", patient);
    throw notFound("Patient record");
  }

  const access = await requirePatientAccess(db, actor, patient);
  return { patient, access };
}

export async function loadEncounter(db, actorish, encounterId) {
  const actor = actorish?.__actor || actorish;
  let encounter = null;
  try {
    encounter = await db.Encounter.get(encounterId);
  } catch (error) {
    if (error?.status === 404) encounter = null;
    else throw error;
  }
  if (!encounter) throw notFound("Encounter");

  if (encounter.tenant_id !== actor.staff.tenant_id) {
    await recordDenial(db, actor, "Encounter", encounterId, "Cross-facility encounter requested");
    throw notFound("Encounter");
  }
  if (actor.branchIds && encounter.branch_id && !actor.branchIds.includes(encounter.branch_id)) {
    await recordDenial(db, actor, "Encounter", encounterId, "Encounter outside the branches this user is assigned to");
    throw notFound("Encounter");
  }

  const { patient, access } = await loadPatient(db, actor, encounter.patient_id);
  return { encounter, patient, access };
}

// ---------------------------------------------------------------------------
// Break-glass
// ---------------------------------------------------------------------------

export async function invokeBreakGlass(db, actorish, { patientId, reason, purpose }) {
  const actor = actorish?.__actor || actorish;
  const staff = actor.staff;
  if (!actor.permissions.has("breakglass.invoke")) {
    throw new AccessError("Your role cannot invoke break-glass access.", "ROLE_DENIED");
  }
  const trimmed = (reason || "").trim();
  if (trimmed.length < 10) {
    throw new AccessError("State a clinical reason of at least 10 characters.", "BAD_REQUEST", 400);
  }

  const patient = await db.Patient.get(patientId).catch(() => null);
  if (!patient || patient.tenant_id !== staff.tenant_id) throw notFound("Patient record");

  const grantedAt = new Date();
  const expiresAt = new Date(grantedAt.getTime() + BREAK_GLASS_MINUTES * 60_000);

  const event = await db.BreakGlassEvent.create({
    tenant_id: staff.tenant_id,
    branch_id: staff.branch_id || "",
    patient_id: patient.id,
    patient_mrn: patient.mrn || "",
    staff_id: staff.id,
    staff_user_id: staff.user_id,
    staff_name: staff.full_name,
    staff_role: staff.staff_role,
    reason: trimmed,
    purpose: purpose || "emergency care",
    granted_at: grantedAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    access_count: 0,
    review_status: "pending",
  });

  await writeAudit(db, actor, {
    action: "break_glass",
    resourceType: "Patient",
    resourceId: patient.id,
    patientId: patient.id,
    patientMrn: patient.mrn || "",
    purpose: purpose || "emergency care",
    detail: trimmed,
    breakGlass: true,
  });

  await writeAudit(db, actor, {
    action: "break_glass_alert",
    resourceType: "BreakGlassEvent",
    resourceId: event.id,
    patientId: patient.id,
    patientMrn: patient.mrn || "",
    purpose: "privacy officer notification",
    detail: `${staff.full_name} opened a restricted record. Review required within 24 hours.`,
    breakGlass: true,
  });

  return event;
}