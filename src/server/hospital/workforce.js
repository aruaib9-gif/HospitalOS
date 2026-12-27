import "server-only";
// Workforce engine: licence checks, shift arithmetic, fatigue rules and the
// roster auto-suggest. Server-only — imported by the workforce server functions
// and by the clinical modules that must refuse an unlicensed signature.
import { AccessError, asList } from "@/server/hospital/access";
import { ROLE_MAP } from "@/lib/hospital/rbac";

// The role a person works a shift in, taken from their assignments. Hands-on
// clinical roles come before clinical management, and both before office roles,
// so a doctor who is also hospital admin is rostered and licensed as a doctor.
const MANAGES = ["medical_director", "head_of_nursing"];
const shiftRank = (key) => {
  const role = ROLE_MAP[key];
  const tier = !role?.is_clinical ? 200 : MANAGES.includes(key) ? 100 : 0;
  return tier + (role?.rank ?? 99);
};

export async function staffRoleMap(db, tenantId) {
  const rows = asList(
    await db.UserRoleAssignment.filter(
      { tenant_id: tenantId, is_active: true },
      { limit: 600 },
    ),
  );
  const map = new Map();
  for (const row of rows) {
    const current = map.get(row.staff_id);
    const rank = shiftRank(row.role_key);
    if (!current || rank < current.rank) {
      map.set(row.staff_id, { role_key: row.role_key, rank, branch_id: row.branch_id || "" });
    }
  }
  return map;
}

export const TZ_OFFSET = "+01:00"; // Africa/Lagos, no daylight saving

// Which regulator a role answers to. Non-clinical roles hold no licence duty.
export const BODY_BY_ROLE = {
  doctor: "MDCN",
  medical_director: "MDCN",
  radiologist: "MDCN",
  radiology_resident: "MDCN",
  nurse: "NMCN",
  head_of_nursing: "NMCN",
  midwife: "NMCN",
  pharmacist: "PCN",
  pharmacy_manager: "PCN",
  pharmacy_technician: "PCN",
  lab_scientist: "MLSCN",
  radiographer: "RRBN",
  sonographer: "RRBN",
};

export const CLINICAL_WORKFORCE_ROLES = Object.keys(BODY_BY_ROLE);

export const DEFAULT_BODIES = [
  { code: "MDCN", name: "Medical and Dental Council of Nigeria", applies_to: ["doctor", "medical_director", "radiologist", "radiology_resident"], licence_label: "Annual practising licence", renewal_months: 12, portal_url: "https://mdcn.gov.ng" },
  { code: "NMCN", name: "Nursing and Midwifery Council of Nigeria", applies_to: ["nurse", "head_of_nursing", "midwife"], licence_label: "Practising licence", renewal_months: 12, portal_url: "https://nmcn.gov.ng" },
  { code: "PCN", name: "Pharmacy Council of Nigeria", applies_to: ["pharmacist", "pharmacy_manager", "pharmacy_technician"], licence_label: "Practising licence", renewal_months: 12, portal_url: "https://pcn.gov.ng" },
  { code: "MLSCN", name: "Medical Laboratory Science Council of Nigeria", applies_to: ["lab_scientist"], licence_label: "Practising licence", renewal_months: 12, portal_url: "https://mlscn.gov.ng" },
  { code: "RRBN", name: "Radiographers Registration Board of Nigeria", applies_to: ["radiographer", "sonographer"], licence_label: "Practising licence", renewal_months: 12, portal_url: "https://rrbn.gov.ng" },
];

export const DEFAULT_SETTING = {
  licence_enforcement: "block",
  licence_grace_days: 0,
  on_duty_access: false,
  on_duty_grace_minutes: 60,
  expiry_alert_days: [90, 60, 30, 7],
  max_hours_week: 48,
  min_rest_hours: 11,
  max_consecutive_nights: 4,
  max_consecutive_days: 6,
  post_call_off: true,
};

export { CERT_LIBRARY } from "@/lib/hospital/workforceReference";

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

export function todayStr() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00${TZ_OFFSET}`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function datesBetween(start, end) {
  const out = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}

export function daysBetween(a, b) {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

export function weekday(dateStr) {
  return new Date(`${dateStr}T12:00:00${TZ_OFFSET}`).getUTCDay();
}

export const isWeekendDate = (dateStr) => [0, 6].includes(weekday(dateStr));

export function weekKey(dateStr) {
  const d = new Date(`${dateStr}T12:00:00${TZ_OFFSET}`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export const DAY_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function workforceSetting(db, tenantId) {
  const rows = asList(
    await db.WorkforceSetting.filter({ tenant_id: tenantId }, { limit: 1 }),
  );
  return { ...DEFAULT_SETTING, ...(rows[0] || {}) };
}

export async function ensureWorkforceSeed(db, tenantId) {
  const bodies = asList(await db.ProfessionalBody.filter({ tenant_id: tenantId }, { limit: 1 }));
  if (!bodies.length) {
    await db.ProfessionalBody.bulkCreate(
      DEFAULT_BODIES.map((b) => ({ ...b, tenant_id: tenantId, is_active: true })),
    );
  }
  const setting = asList(await db.WorkforceSetting.filter({ tenant_id: tenantId }, { limit: 1 }));
  if (!setting.length) {
    await db.WorkforceSetting.create({
      tenant_id: tenantId,
      ...DEFAULT_SETTING,
      qr_secret: `ward-${Math.random().toString(36).slice(2, 10)}`,
    });
  }
}

// ---------------------------------------------------------------------------
// Licence state
// ---------------------------------------------------------------------------

// A licence is judged against a date, never against "now": a roster is built
// weeks ahead, so the question is always "licensed on that shift?".
export function licenceState(record, { date = todayStr(), graceDays = 0 } = {}) {
  if (!record) return { state: "missing", daysLeft: null, label: "No licence on file" };
  if (record.status === "suspended") {
    return { state: "suspended", daysLeft: null, label: "Licence suspended" };
  }
  const expiry = record.expiry_date || "";
  const daysLeft = expiry ? daysBetween(date, expiry) : null;
  const graceUntil = record.grace_until || (graceDays > 0 && expiry ? addDays(expiry, graceDays) : "");
  const inGrace = daysLeft !== null && daysLeft < 0 && graceUntil && date <= graceUntil;

  if (daysLeft !== null && daysLeft < 0 && !inGrace) {
    return { state: "expired", daysLeft, label: `Expired ${Math.abs(daysLeft)} day(s) ago` };
  }
  if (record.status === "unverified") {
    return { state: "unverified", daysLeft, label: "Not yet verified" };
  }
  if (inGrace) {
    return { state: "grace", daysLeft, label: `In grace until ${graceUntil}` };
  }
  if (daysLeft !== null && daysLeft <= 30) {
    return { state: "expiring", daysLeft, label: `Expires in ${daysLeft} day(s)` };
  }
  return { state: "valid", daysLeft, label: expiry ? `Valid to ${expiry}` : "Valid" };
}

export const LICENCE_TONE = {
  valid: "success",
  expiring: "warning",
  grace: "warning",
  unverified: "warning",
  expired: "danger",
  suspended: "danger",
  missing: "neutral",
};

export async function loadCredentialIndex(db, tenantId, staffIds) {
  const ids = [...new Set((staffIds || []).filter(Boolean))];
  const index = new Map(ids.map((id) => [id, { licences: [], certifications: [], documents: [] }]));
  if (!ids.length) return index;

  const [licences, certs] = await Promise.all([
    db.StaffLicence.filter({ tenant_id: tenantId, staff_id: { $in: ids } }, { limit: 600 }),
    db.StaffCertification.filter({ tenant_id: tenantId, staff_id: { $in: ids } }, { limit: 800 }),
  ]);
  for (const row of asList(licences)) {
    index.get(row.staff_id)?.licences.push(row);
  }
  for (const row of asList(certs)) {
    index.get(row.staff_id)?.certifications.push(row);
  }
  return index;
}

function bestLicence(entry, body) {
  const rows = (entry?.licences || []).filter((l) => !body || l.body_code === body);
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => String(b.expiry_date).localeCompare(String(a.expiry_date)))[0];
}

function certOk(entry, code, date) {
  const rows = (entry?.certifications || []).filter((c) => c.code === code);
  if (!rows.length) return false;
  return rows.some((c) => {
    if (c.status === "expired") return false;
    return !c.expiry_date || c.expiry_date >= date;
  });
}

// The one licence question the whole product asks. `activity` names what the
// person is about to do, so the refusal reads like a sentence.
export async function isLicensedFor(db, { staff, activity = "clinical work", date = todayStr(), requiredCerts = [], index, strict = false }) {
  const role = staff.staff_role || "";
  const body = BODY_BY_ROLE[role];
  if (!body) return { allowed: true, state: "not_required", reason: "", body: "" };

  const setting = await workforceSetting(db, staff.tenant_id);
  const credentials = index || (await loadCredentialIndex(db, staff.tenant_id, [staff.id]));
  const entry = credentials.get(staff.id) || { licences: [], certifications: [] };

  let record = bestLicence(entry, body);
  if (!record && staff.licence_expiry) {
    // Records captured before credentialing existed still count.
    record = {
      body_code: body,
      expiry_date: staff.licence_expiry,
      status: "verified",
      licence_number: staff.licence_number || "",
      legacy: true,
    };
  }

  if (!record) {
    const allowed = setting.licence_enforcement === "warn";
    return {
      allowed,
      state: "missing",
      body,
      reason: `No ${body} licence is on file, so ${activity} cannot be signed off.`,
      canOverride: allowed,
    };
  }

  const state = licenceState(record, { date, graceDays: Number(setting.licence_grace_days) || 0 });
  const certProblems = requiredCerts
    .filter(Boolean)
    .filter((code) => !certOk(entry, code, date))
    .map((code) => `${code} certification`);

  const licenceBad = ["expired", "unverified", "suspended"].includes(state.state);
  if (!licenceBad && !certProblems.length) {
    return {
      allowed: true,
      state: state.state,
      body,
      reason: state.state === "expiring" ? `${body} licence ${state.label.toLowerCase()}.` : "",
      canOverride: false,
    };
  }

  const problems = [
    licenceBad ? `${body} licence: ${state.label.toLowerCase()}` : "",
    certProblems.length ? `missing or expired ${certProblems.join(", ")}` : "",
  ].filter(Boolean);

  const warnOnly = setting.licence_enforcement === "warn";
  return {
    allowed: warnOnly,
    state: state.state,
    body,
    reason: `${problems.join("; ")}. ${warnOnly ? "The medical director may override this for a stated reason." : "This blocks " + activity + "."}`,
    canOverride: warnOnly,
  };
}

// Called by the clinical modules at the moment of signing. It never invents a
// block where no credential record exists: the modules keep their own check on
// the legacy licence fields, so a facility that has not started credentialing
// is not locked out of its own records.
export async function assertLicensed(db, staff, activity) {
  const index = await loadCredentialIndex(db, staff.tenant_id, [staff.id]);
  const entry = index.get(staff.id);
  if (!entry || !entry.licences.length) return null;
  const result = await isLicensedFor(db, { staff, activity, index });
  if (!result.allowed) {
    throw new AccessError(
      `${result.reason} Renew and verify the licence under Workforce → Credentials.`,
      "LICENCE_INVALID",
    );
  }
  return result;
}

// ---------------------------------------------------------------------------
// Shifts, hours and fatigue
// ---------------------------------------------------------------------------

export function shiftWindow(date, template) {
  const start = new Date(`${date}T${template.start_time || "08:00"}:00${TZ_OFFSET}`);
  let end = new Date(`${date}T${template.end_time || "14:00"}:00${TZ_OFFSET}`);
  if (end.getTime() <= start.getTime()) end = new Date(end.getTime() + 86_400_000);
  const hours = Math.round(((end.getTime() - start.getTime()) / 3_600_000) * 10) / 10;
  return { start_at: start.toISOString(), end_at: end.toISOString(), hours };
}

// Rules are advisory until a manager signs the roster, then they are the
// evidence that the roster was checked. Returns human sentences.
export function fatigueWarnings({ existing = [], candidate, rules = DEFAULT_SETTING }) {
  const warnings = [];
  const others = existing.filter((a) => a.id !== candidate.id && a.status !== "cancelled");
  const week = weekKey(candidate.date);

  const weekly = others
    .filter((a) => weekKey(a.date) === week)
    .reduce((sum, a) => sum + (Number(a.hours) || 0), 0);
  const maxHours = Number(rules.max_hours_week) || DEFAULT_SETTING.max_hours_week;
  if (weekly + (Number(candidate.hours) || 0) > maxHours) {
    warnings.push(
      `Weekly hours: ${Math.round((weekly + Number(candidate.hours || 0)) * 10) / 10} h against a ${maxHours} h limit.`,
    );
  }

  const earlier = others
    .filter((a) => a.end_at && a.end_at <= candidate.start_at)
    .sort((a, b) => String(b.end_at).localeCompare(String(a.end_at)))[0];
  if (earlier?.end_at) {
    const rest =
      (new Date(candidate.start_at).getTime() - new Date(earlier.end_at).getTime()) / 3_600_000;
    const minRest = Number(rules.min_rest_hours) || DEFAULT_SETTING.min_rest_hours;
    if (rest < minRest) {
      warnings.push(
        `Rest: ${Math.round(rest * 10) / 10} h between shifts, below the ${minRest} h minimum.`,
      );
    }
  }

  if (candidate.kind === "night") {
    let nights = 0;
    let cursor = addDays(candidate.date, -1);
    while (others.some((a) => a.date === cursor && a.kind === "night") && nights < 30) {
      nights += 1;
      cursor = addDays(cursor, -1);
    }
    const maxNights = Number(rules.max_consecutive_nights) || DEFAULT_SETTING.max_consecutive_nights;
    if (nights + 1 > maxNights) {
      warnings.push(`Nights: this would be night ${nights + 1} in a row (limit ${maxNights}).`);
    }
  }

  if (rules.post_call_off && others.some((a) => a.date === addDays(candidate.date, -1) && a.kind === "call")) {
    warnings.push("Post-call: this falls on the day after a 24-hour call.");
  }

  let run = 0;
  let cursor = addDays(candidate.date, -1);
  while (others.some((a) => a.date === cursor) && run < 30) {
    run += 1;
    cursor = addDays(cursor, -1);
  }
  const maxDays = Number(rules.max_consecutive_days) || DEFAULT_SETTING.max_consecutive_days;
  if (run + 1 > maxDays) {
    warnings.push(`Consecutive days: this would be day ${run + 1} in a row (limit ${maxDays}).`);
  }

  return warnings;
}

// ---------------------------------------------------------------------------
// Staffing gaps
// ---------------------------------------------------------------------------

export function computeGaps({ dates, templates, requirements, assignments, credentials }) {
  const gaps = [];
  const active = requirements.filter((r) => r.is_active !== false);
  const bySlot = new Map();
  for (const a of assignments) {
    const key = `${a.date}|${a.shift_template_id}`;
    if (!bySlot.has(key)) bySlot.set(key, []);
    bySlot.get(key).push(a);
  }

  for (const date of dates) {
    for (const template of templates) {
      const rows = bySlot.get(`${date}|${template.id}`) || [];
      const required = active.filter((r) => r.shift_template_id === template.id);
      if (!required.length) continue;
      for (const req of required) {
        const matching = rows.filter((a) => {
          if (req.role_key && a.staff_role !== req.role_key) return false;
          if (req.required_certification) {
            const certs = credentials?.get(a.staff_id)?.certifications || [];
            const ok = certs.some(
              (c) =>
                c.code === req.required_certification &&
                c.status !== "expired" &&
                (!c.expiry_date || c.expiry_date >= date),
            );
            if (!ok) return false;
          }
          return true;
        });
        const need = Number(req.min_staff) || 0;
        if (matching.length < need) {
          gaps.push({
            date,
            shift_template_id: template.id,
            shift_code: template.code,
            shift_name: template.name,
            role_key: req.role_key,
            required_certification: req.required_certification || "",
            min_staff: need,
            have: matching.length,
            missing: need - matching.length,
            detail: `${template.name} · ${req.role_key}${req.required_certification ? ` (${req.required_certification})` : ""}: ${matching.length} of ${need}`,
          });
        }
      }
    }
  }
  return gaps;
}

export async function holidayMap(db, tenantId, from, to) {
  const rows = asList(
    await db.PublicHoliday.filter(
      { tenant_id: tenantId, date: { $gte: from, $lte: to } },
      { limit: 200 },
    ),
  );
  return new Map(rows.map((h) => [h.date, h.name]));
}

// ---------------------------------------------------------------------------
// Auto-suggest
// ---------------------------------------------------------------------------

// A greedy, deterministic draft: hardest requirements first, then the person
// with the lightest load and the fewest nights/weekends/holidays so far. It
// never assigns someone whose licence is not good on that date, who is on
// approved leave, or who would break a hard fatigue rule.
export function suggestAssignments({
  dates,
  templates,
  requirements,
  staff,
  credentials,
  existing = [],
  leaveBlocks,
  holidays,
  rules = DEFAULT_SETTING,
  setting,
}) {
  const planned = [];
  const created = [];
  const gaps = [];
  const load = new Map(staff.map((s) => [s.id, { hours: 0, nights: 0, weekends: 0, holidays: 0 }]));

  const onLeave = (staffId, date) =>
    leaveBlocks.some((l) => l.staff_id === staffId && l.start_date <= date && l.end_date >= date);

  const licensed = (person, date) => {
    const entry = credentials.get(person.id);
    const body = BODY_BY_ROLE[person.staff_role];
    if (!body) return true;
    const rows = (entry?.licences || []).filter((l) => l.body_code === body);
    const record = rows.slice().sort((a, b) => String(b.expiry_date).localeCompare(String(a.expiry_date)))[0];
    if (!record) return false;
    const state = licenceState(record, { date, graceDays: Number(setting?.licence_grace_days) || 0 });
    return !["expired", "unverified", "suspended"].includes(state.state);
  };

  const hasCert = (person, code, date) => {
    if (!code) return true;
    const rows = credentials.get(person.id)?.certifications || [];
    return rows.some(
      (c) => c.code === code && c.status !== "expired" && (!c.expiry_date || c.expiry_date >= date),
    );
  };

  const allFor = (staffId) => [...existing, ...planned].filter((a) => a.staff_id === staffId);

  for (const date of dates) {
    for (const template of templates) {
      const required = requirements
        .filter((r) => r.shift_template_id === template.id && r.is_active !== false)
        .sort((a, b) => (Number(b.min_staff) || 0) - (Number(a.min_staff) || 0));
      const window = shiftWindow(date, template);
      for (const req of required) {
        const need = Number(req.min_staff) || 0;
        let filled = planned.filter(
          (a) => a.date === date && a.shift_template_id === template.id && a.staff_role === req.role_key,
        ).length;
        if (filled >= need) continue;

        const pool = staff
          .filter((p) => p.staff_role === req.role_key && p.is_active !== false)
          .filter((p) => licensed(p, date) && hasCert(p, req.required_certification, date))
          .filter((p) => !onLeave(p.id, date))
          .filter((p) => !allFor(p.id).some((a) => a.date === date))
          .map((p) => {
            const stats = load.get(p.id);
            const warnings = fatigueWarnings({
              existing: allFor(p.id),
              candidate: { date, ...window, kind: template.kind },
              rules,
            });
            const score =
              stats.hours * 4 +
              stats.nights * 9 +
              stats.weekends * 6 +
              stats.holidays * 10 +
              warnings.length * 40;
            return { person: p, warnings, score };
          })
          .filter((c) => c.warnings.length === 0)
          .sort((a, b) => a.score - b.score);

        for (const candidate of pool) {
          if (filled >= need) break;
          const person = candidate.person;
          const assignment = {
            staff_id: person.id,
            user_id: person.user_id || "",
            staff_name: person.full_name,
            staff_role: person.staff_role,
            grade: person.grade || "",
            date,
            shift_template_id: template.id,
            shift_code: template.code,
            shift_name: template.name,
            kind: template.kind || "day",
            ...window,
            is_public_holiday: holidays.has(date),
            is_weekend: isWeekendDate(date),
            status: "draft",
            licence_state: "valid",
            warnings: [],
          };
          planned.push(assignment);
          created.push(assignment);
          const stats = load.get(person.id);
          stats.hours += window.hours;
          if (template.kind === "night") stats.nights += 1;
          if (assignment.is_weekend) stats.weekends += 1;
          if (assignment.is_public_holiday) stats.holidays += 1;
          filled += 1;
        }

        if (filled < need) {
          gaps.push({
            date,
            shift_template_id: template.id,
            shift_code: template.code,
            shift_name: template.name,
            role_key: req.role_key,
            required_certification: req.required_certification || "",
            min_staff: need,
            have: filled,
            missing: need - filled,
            detail: `${template.name} · ${req.role_key}${req.required_certification ? ` (${req.required_certification})` : ""}: no eligible staff left`,
          });
        }
      }
    }
  }

  return { assignments: created, gaps };
}