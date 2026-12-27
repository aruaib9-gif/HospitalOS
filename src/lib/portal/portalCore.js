// Patient portal rules: who may see what. Pure functions, no database, so each
// rule can be tested on its own. The server passes every record through
// `shapeRecord` before it leaves; screens never filter.

export const IDLE_MINUTES = 10;
export const FRESH_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5; // wrong dates of birth against one code
export const MAX_FAILURES_PER_DAY = 10; // wrong codes from one account

// Server errors reach the browser as text only, so these two are matched on it.
export const SIGN_IN_AGAIN = "Please sign in again to keep your record safe.";
export const CONFIRM_FIRST = "Please confirm it is you first.";
export const NO_MATCH = "That code and date of birth do not match. Check both, or ask at reception.";
export const NOT_AVAILABLE = "We cannot open this account. Please call or visit your hospital.";

export const SCOPES = {
  appointments: "Appointments only",
  appointments_bills: "Appointments and bills",
  full: "Full record",
};

export const PROXY_TYPES = {
  parent: "Parent or guardian",
  caregiver: "Caregiver",
  legal_authority: "Legal authority",
};

export const DEFAULT_SETTING = {
  preregistration: false,
  invite_hours: 72,
  reduce_age: 16,
  confidential_age: 13,
  hide_hours: 24,
  confidential_clinic_ids: [],
  confidential_tests: ["75622-1", "2106-3"], // HIV screening, pregnancy test
  confirmed_at: "",
};

// Without letters and digits that look alike on a printed slip.
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 10;

export function normalizeCode(text) {
  const clean = String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === CODE_LENGTH && [...clean].every((c) => CODE_ALPHABET.includes(c)) ? clean : "";
}

export const formatCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;

export function ageOn(birthDate, day) {
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate || "");
  if (!b) return null;
  const years = Number(day.slice(0, 4)) - Number(b[1]);
  return day.slice(5, 10) < `${b[2]}-${b[3]}` ? years - 1 : years;
}

export function birthdayAt(birthDate, age) {
  return `${Number(birthDate.slice(0, 4)) + age}${birthDate.slice(4, 10)}`;
}

export const proxyLive = (proxy, day) => proxy.status === "active" && proxy.valid_from <= day && proxy.valid_to >= day;

// A parent's full access falls back by itself on the child's birthday. An
// unknown age counts as old enough, so a missing date never widens access.
export function effectiveScope(proxy, birthDate, day, setting) {
  if (proxy.type !== "parent" || proxy.scope !== "full" || proxy.youth_consent_at) return proxy.scope;
  const age = ageOn(birthDate, day);
  return age === null || age >= setting.reduce_age ? "appointments_bills" : "full";
}

// Adolescent confidential services: hidden from a parent whatever the scope or
// consent on file.
export function hidesConfidential(relation, birthDate, day, setting) {
  if (relation !== "parent") return false;
  const age = ageOn(birthDate, day);
  return age === null || age >= setting.confidential_age;
}

// For one booking or today's visit: may this person know about this clinic?
export function clinicHidden(relation, birthDate, clinicId, day, setting) {
  if (!hidesConfidential(relation, birthDate, day, setting)) return false;
  return !setting.confirmed_at || setting.confidential_clinic_ids.includes(clinicId);
}

// Contact details and choices: the patient, or whoever answers for them by law.
export const managesProfile = (person) => person.relation === "self" || (person.scope === "full" && person.relation !== "caregiver");

export function sensitiveHidden(account, setting, now) {
  return !!account.contact_changed_at && Date.parse(account.contact_changed_at) + setting.hide_hours * 3_600_000 > now;
}

const hm = (list) => new Set(list || []);

/**
 * What counts as private for this person. Shared by every page that shows
 * visits, results, medicines, documents or bills.
 *
 * person: { relation: "self" | proxy type, scope, unverified, birth_date }
 * raw:    { encounters, appointments, orders } as stored
 * view:   { day, setting, clinicNames, fresh, hideSensitive }
 */
export function privacyRules(person, raw, view) {
  const { setting, day } = view;
  const parentGate = hidesConfidential(person.relation, person.birth_date, day, setting);
  // Until the hospital has confirmed its list, everything counts as confidential.
  const listUnknown = parentGate && !setting.confirmed_at;
  const clinics = hm(setting.confidential_clinic_ids);
  const names = hm(view.clinicNames);
  const codes = hm(setting.confidential_tests);

  const privateVisits = new Set();
  for (const e of raw.encounters) if (names.has(e.department)) privateVisits.add(e.id);
  for (const a of raw.appointments) if (clinics.has(a.clinic_id) && a.encounter_id) privateVisits.add(a.encounter_id);
  const known = new Set(raw.encounters.map((e) => e.id));
  // A visit too old to be in this list cannot be ruled out, so a parent does not see it.
  const visitPrivate = (id) => !!id && (privateVisits.has(id) || (parentGate && !known.has(id)));
  const orderPrivate = (o) => codes.has(o.test_code) || visitPrivate(o.encounter_id);
  const appointmentPrivate = (a) => clinics.has(a.clinic_id) || visitPrivate(a.encounter_id);
  const privateInvoices = new Set(raw.orders.filter(orderPrivate).map((o) => o.invoice_id).filter(Boolean));
  const invoicePrivate = (i) => visitPrivate(i.encounter_id) || privateInvoices.has(i.id) || (i.lines || []).some((l) => codes.has(l.code));

  return {
    parentGate,
    listUnknown,
    visitPrivate,
    orderPrivate,
    appointmentPrivate,
    invoicePrivate,
    opensSensitive: person.scope === "full" && view.fresh && !view.hideSensitive,
    lock: view.hideSensitive ? "wait" : "confirm",
  };
}

// Bills, results, medicines and documents have their own rules in billCore.js,
// releaseCore.js, medicineCore.js and portalResults.js.
export function shapeRecord(person, raw, view) {
  if (person.unverified) return { appointments: [], visits: [], notes: [] };
  const { parentGate, listUnknown, visitPrivate, appointmentPrivate } = privacyRules(person, raw, view);
  const full = person.scope === "full";

  const appointments = raw.appointments
    .filter((a) => !(parentGate && (listUnknown || appointmentPrivate(a))))
    .map((a) => ({ id: a.id, clinic: a.clinic_name || "Clinic", with: a.clinician_name || "", at: a.scheduled_at, status: a.status }));

  const visits = full
    ? raw.encounters
        .filter((e) => e.status !== "cancelled" && !(parentGate && (listUnknown || visitPrivate(e.id))))
        .map((e) => ({ id: e.id, department: e.department || "Outpatient", with: e.clinician_name || "", at: e.started_at || e.created_date, status: e.status }))
    : [];

  return {
    appointments,
    visits,
    // Says that something may be missing, never what.
    notes: parentGate ? ["Some services for young people are private and are not shown here."] : [],
  };
}
