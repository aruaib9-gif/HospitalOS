// Which results may reach a patient, and how they look. Pure functions, no
// database. When anything is unknown the answer is "a clinician first".
import { privacyRules } from "./portalCore.js";

export const RELEASE_DEFAULT = { auto_hours: 4, remind_days: 7, escalate_days: 14, images: false, categories: [], heads: [] };

export const CATEGORIES = { auto: "Automatic when normal", clinician: "Clinician releases", never: "Never in the portal" };

export const ruleKey = (source, code) => `${source}:${code}`;

const SENSITIVE_LAB =
  /\bhiv\b|hepatitis\s*(b|c)|\bhbs|\bhbv\b|\bhcv\b|syphilis|vdrl|\brpr\b|tpha|treponem|chlamydia|gonorrh|herpes|\bhpv\b|trichomon|pregnan|\bhcg\b|histo|cytolog|\bpap\b|biops|tumou?r|\bpsa\b|prostate.specific|\bcea\b|\bafp\b|\bca\s*-?\s*(125|15|19)|genetic|genotype|karyotyp|\bbrca|drug screen|drugs of abuse|alcohol|ethanol|toxicolog|cannab|psychiatr/i;
const SENSITIVE_IMAGING = /obstet|pregnan|fetal|foetal|antenatal|dating|nuchal|hysterosalping/i;
const HIV = /\bhiv\b|human immunodeficiency/i;
// Mentioning it is enough, even to rule it out: a clinician reads it first.
const CANCER = /malignan|cancer|carcinom|sarcoma|lymphoma|leuka?emi|melanoma|metasta|neoplas|tumou?r|blastoma|myeloma|\bmass(es)?\b|space.occupying|suspicious|bi-?rads\s*(category\s*)?[3-6]/i;
// Words that contradict "the whole result is normal".
const ABNORMAL = /\bpositive\b|(?<!non[- ]?)\breactive\b|\+|(?<!\b(not|none|no [\w ]{1,30}) )\bdetected\b|(?<!\bno )\bgrowth of\b/i;

export const isSensitiveName = (source, name) => (source === "lab" ? SENSITIVE_LAB : SENSITIVE_IMAGING).test(name || "");
export const mentionsCancer = (text) => CANCER.test(text || "");
export const lockedToClinician = (name) => HIV.test(name || "");

export function categoryOf(setting, source, code, name) {
  const chosen = setting.categories.find((c) => c.key === ruleKey(source, code))?.category;
  if (chosen === "auto" && lockedToClinician(name)) return "clinician";
  return chosen || (isSensitiveName(source, name) ? "clinician" : "auto");
}

// A number counts as normal only against a range. Words count only when the
// lab has said the whole result is normal and the words do not disagree.
export function labIsNormal({ flag, value, numeric, low, high, comment, confirmed }) {
  if (flag !== "normal" || (comment || "").trim()) return false;
  if (numeric !== null && numeric !== undefined && (low ?? high ?? null) !== null) return true;
  return !!confirmed && !ABNORMAL.test(value || "");
}

/** result: { source, code, name, normal, critical, text } */
export function decideRelease(result, setting) {
  const category = categoryOf(setting, result.source, result.code, result.name);
  const cancer = mentionsCancer(result.text);
  const sensitive = category !== "auto" || cancer;
  if (category === "never") return { category, sensitive, reasons: ["Never shown in the portal"] };
  const reasons = [];
  if (category === "clinician") reasons.push("Sensitive test");
  if (cancer) reasons.push("Mentions possible cancer");
  if (result.critical) reasons.push("Critical");
  else if (!result.normal) reasons.push("Not confirmed as normal");
  return { category: reasons.length ? "clinician" : "auto", sensitive, reasons };
}

export const statusFor = (decision, setting) => (decision.category === "never" ? "collect" : decision.category === "clinician" ? "held" : setting.auto_hours > 0 ? "scheduled" : "released");

// A corrected result the patient could already see. It stays visible when it is
// normal, or when a clinician had released it and only the number moved.
export function statusAfterCorrection(before, decision, next, setting) {
  const seen = before.status === "released";
  if (!seen) return statusFor(decision, setting);
  if (decision.category === "auto") return "released";
  if (decision.category === "never") return "collect";
  const sameMeaning = next.source === "lab" && next.numeric && !next.critical && !decision.sensitive && before.flag === next.flag;
  return ["clinician", "discussed"].includes(before.how) && sameMeaning ? "released" : "held";
}

const FLAG_WORDS = { low: "Lower than normal", high: "Higher than normal", critical_low: "Much lower than normal", critical_high: "Much higher than normal" };

export function flagWords(flag, normal) {
  if (FLAG_WORDS[flag]) return FLAG_WORDS[flag];
  return normal ? "Normal" : "";
}

const lagosDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }) : "");

function groupWaiting(rows) {
  const groups = new Map();
  for (const row of rows) {
    const kind = row.status === "collect" ? "collect" : row.was_seen ? "correcting" : "discuss";
    const id = `${kind}:${row.visit_date}`;
    groups.set(id, { id, kind, date: row.visit_date, count: (groups.get(id)?.count || 0) + 1 });
  }
  return [...groups.values()];
}

/**
 * raw:  { releases, orders, imaging, reports, addenda, encounters, appointments }
 * view: portal view plus { explanations: { [key]: { what, high, low } }, images }
 */
export function shapeResults(person, raw, view) {
  if (person.unverified || person.scope !== "full") return { results: [], waiting: [], locked: "", notes: [] };
  const rules = privacyRules(person, raw, view);
  const labs = new Map(raw.orders.map((o) => [o.id, o]));
  const scans = new Map(raw.imaging.map((o) => [o.id, o]));
  const reports = new Map(raw.reports.map((r) => [r.id, r]));
  const results = [];
  const waiting = [];
  let locked = "";

  for (const row of raw.releases) {
    const order = (row.source === "lab" ? labs : scans).get(row.order_id);
    if (!order || row.status === "withdrawn") continue;
    const isPrivate = row.sensitive || rules.orderPrivate(order);
    if (rules.parentGate && (rules.listUnknown || isPrivate)) continue;
    if (row.status === "held" || row.status === "collect") waiting.push(row);
    if (row.status !== "released" || order.status !== "released" || order.entered_in_error) continue;
    if (isPrivate && !rules.opensSensitive) {
      locked = rules.lock;
      results.push({ id: row.id, name: "Private result", locked: rules.lock });
      continue;
    }
    const base = {
      id: row.id,
      source: row.source,
      name: row.name,
      at: order.released_at,
      note: row.note || "",
      by: row.how === "auto" ? "" : row.released_by_name,
      corrected_on: row.corrected_at ? lagosDay(row.corrected_at) : "",
      about: view.explanations[ruleKey(row.source, row.code)] || null,
    };
    if (row.source === "lab") {
      results.push({ ...base, code: row.code, value: order.result_value, unit: order.result_unit || "", range: order.reference_range || "", flag: order.result_flag || "", words: flagWords(order.result_flag, row.normal) });
      continue;
    }
    const report = reports.get(order.report_id);
    if (!report || report.status !== "final") continue;
    results.push({
      ...base,
      summary: row.summary || "",
      report: { findings: report.findings || "", impression: report.impression || "", recommendation: report.recommendation || "", by: report.signed_by_name || "" },
      addenda: raw.addenda.filter((a) => a.report_id === report.id).map((a) => ({ id: a.id, body: a.body, at: a.created_at })),
      images: view.images && order.image_count > 0,
    });
  }

  for (const result of results) {
    if (!result.code) continue;
    const same = results.filter((r) => r.code === result.code && r.unit === result.unit && r.value !== "" && Number.isFinite(Number(r.value)));
    result.trend = same.length > 1 ? same.map((r) => ({ at: r.at, value: Number(r.value) })).sort((a, b) => (a.at < b.at ? -1 : 1)) : [];
  }
  return {
    results: results.sort((a, b) => ((a.at || "") < (b.at || "") ? 1 : -1)),
    waiting: groupWaiting(waiting),
    locked,
    notes: rules.parentGate ? ["Some services for young people are private and are not shown here."] : [],
  };
}

export const daysHeld = (row, now) => Math.floor((now - Date.parse(row.held_at)) / 86_400_000);

export function chaseDue(row, setting, now) {
  if (row.status !== "held" || !row.held_at) return "";
  const days = daysHeld(row, now);
  if (days >= setting.escalate_days && !row.escalated_at) return "escalate";
  if (days >= setting.remind_days && !row.reminded_at && !row.escalated_at) return "remind";
  return "";
}
