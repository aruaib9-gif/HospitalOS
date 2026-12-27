// Rules for messages, complaints and data requests. Pure functions, no
// database, shared by the screens and the server so both decide the same.
import { addDays, lagosDay, weekdayOf } from "../hospital/bookingCore.js";
import { managesProfile } from "./portalCore.js";

export const SERVICE_DEFAULT = {
  emergency_phone: "",
  named_clinicians: false,
  urgent_words: [],
  survey_on: true,
  survey_hours: 2,
  ack_days: 2,
  complaint_days: 20,
  complaint_owner_id: "",
  data_days: 30,
  data_owner_id: "",
  copy_days: 14,
  report_fee_kobo: 0,
  retention_years: 10,
};

export const MAX_FILES = 3;
export const LATE_TEXT = "We're running late, sorry";

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export const CATEGORIES = { appointment: "Appointment", prescription: "Prescription", result: "Question about a result", billing: "Bill or payment", other: "Something else" };

const BY_SCOPE = { appointments: ["appointment", "other"], appointments_bills: ["appointment", "billing", "other"], full: Object.keys(CATEGORIES) };
export const categoriesFor = (scope) => BY_SCOPE[scope] || [];

// Matched against text in lower case with everything but letters removed.
// English and Pidgin only; a hospital can add its own words. A missed word is
// always possible, so the notice above the form never depends on this.
const URGENT = [
  ["chest pain", /\bchest\b.{0,20}\b(pain|tight|heavy|hurt)|\b(pain|tight\w*|hurt\w*)\b.{0,25}\bchest\b/],
  ["breathing", /\b(cant|cannot|can not|couldnt|unable to|difficult|difficulty|trouble|hard|struggling|no fit|not|stopped)\b.{0,15}\bbreath|\bshort(ness)? of breath|\bbreathless|\bchoking/],
  ["bleeding", /\bbleed|\bhaemorrhag|\bhemorrhag|\bblood dey\b|\b(vomit\w*|cough\w*|passing|losing|lost)\b.{0,12}\bblood/],
  ["suicide", /\bsuicid|\bkill (myself|himself|herself|themselves)|\bend (my|his|her) life|\bwant to die\b|\b(harm|hurt)\w* (myself|himself|herself)|\bself harm/],
  ["unconscious", /\bunconscious|\bpassed out|\bfaint|\bcollapsed|\b(wont|not|cant|no dey) wak/],
  ["fit or seizure", /\bseizure|\bconvuls|\bhaving (a )?fits?\b/],
  ["stroke", /\bstroke\b|\bface\b.{0,12}\bdroop|\b(cant|cannot|can not) move (my|his|her)\b/],
  ["poisoning", /\boverdos|\bpoison|\bswallowed\b|\bsnake ?bit/],
  ["pregnancy emergency", /\bwaters? (has |have |don )?(broke|broken|burst)|\bbaby\b.{0,20}\b(not|stopped|no dey)\b.{0,8}\bmov/],
  ["severe pain", /\b(severe|unbearable|worst)\b.{0,15}\b(pain|headache)|\bdying\b|\bemergency\b/],
];

const plain = (text) =>
  ` ${String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'\u2018\u2019`]/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim()} `;

export function urgentTerms(text, extra = []) {
  const clean = plain(text);
  return [...URGENT.filter(([, pattern]) => pattern.test(clean)).map(([name]) => name), ...extra.filter((word) => plain(word).trim() && clean.includes(plain(word).trimEnd()))];
}

// A carer reads only what they wrote themselves, and only while their access
// still covers it. The patient reads everything about them.
export function seesConversation(person, userId, conversation, parentGate) {
  if (person.relation === "self") return true;
  return conversation.started_by_id === userId && categoriesFor(person.scope).includes(conversation.category) && !(parentGate && conversation.confidential);
}

// "Ada Obi about Tunde Obi", so staff never mistake a carer for the patient.
export const senderLine = (name, relation, patientName) => (relation === "self" ? name : `${name} about ${patientName}`);

export const isLate = (row, now) => row.status === "open" && !!row.waiting && !!row.due_at && Date.parse(row.due_at) <= now;

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

// Close of business (17:00 in Lagos) on the nth working day after today.
export function workingDue(iso, days, holidays = []) {
  const off = new Set(holidays);
  let day = lagosDay(iso);
  let left = days;
  while (left > 0) {
    day = addDays(day, 1);
    if (![0, 6].includes(weekdayOf(day)) && !off.has(day)) left -= 1;
  }
  return `${day}T16:00:00.000Z`;
}

export function ageText(iso, now) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export const days = (n) => `${n} working day${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------------------
// Feedback and complaints
// ---------------------------------------------------------------------------

export const RATINGS = ["", "Very poor", "Poor", "OK", "Good", "Very good"];
export const COMPLAINT_ABOUT = { care: "The care I got", staff: "How staff treated me", waiting: "Waiting too long", billing: "Bills or payment", privacy: "My privacy", facilities: "The building or equipment", other: "Something else" };
export const COMPLAINT_STATUS = { received: "Received", investigating: "Being looked into", responded: "Answered", closed: "Closed" };
export const OUTCOMES = { upheld: "Upheld", partly_upheld: "Partly upheld", not_upheld: "Not upheld" };

// ---------------------------------------------------------------------------
// Data requests
// ---------------------------------------------------------------------------

export const REQUEST_KINDS = {
  copy: { label: "A copy of my records", hint: "A summary you can read, and a file another hospital can load." },
  correction: { label: "Correct something", hint: "Something in the record is wrong or missing." },
  restriction: { label: "Limit how my data is used", hint: "For example, while a mistake is being checked." },
  objection: { label: "Object to a use of my data", hint: "Say which use you do not agree with." },
  deletion: { label: "Delete my data", hint: "Medical records must be kept for some years. We explain what we can do." },
  report: { label: "A medical report for someone else", hint: "For an employer, insurer, school or embassy." },
};
export const REQUEST_STATUS = { received: "Received", in_progress: "Being worked on", with_clinician: "With the clinician", ready: "Ready to download", completed: "Done", refused: "Not agreed" };
export const OPEN_REQUEST = ["received", "in_progress", "with_clinician", "ready"];
export const TARGETS = { details: "My name, date of birth or sex", visit: "Something from a visit", allergy: "An allergy", other: "Something else" };

// The patient, a parent with full access, or a legal authority with full
// access. Never a caregiver, and never someone who only sees appointments.
export const canRequest = (person) => !person.unverified && managesProfile(person);

export const dataDue = (iso, count) => addDays(lagosDay(iso), count);

const addYears = (day, years) => `${Number(day.slice(0, 4)) + years}${day.slice(4, 10)}`;

// Counted from the last visit, or from the 18th birthday for a child,
// whichever is later. With no visit on file it counts from today.
export function retainUntil({ birthDate, lastVisit, today, years }) {
  const starts = [lastVisit || today];
  if (birthDate) starts.push(addYears(birthDate.slice(0, 10), 18));
  return addYears(starts.sort().at(-1), years);
}

export const reference = (prefix, code) => `${prefix}-${code.slice(0, 4)}-${code.slice(4, 8)}`;
