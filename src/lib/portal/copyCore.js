// What goes into a copy of someone's records, and the same copy as FHIR R4.
// Pure functions, no database. The rules are the ones the portal screens use.
import { PRIVATE_ATC } from "./medicineCore.js";
import { privacyRules } from "./portalCore.js";

const VITALS = [
  ["temperature_c", "Temperature", "8310-5", "Cel", "C"],
  ["systolic", "Blood pressure, upper", "8480-6", "mm[Hg]", "mmHg"],
  ["diastolic", "Blood pressure, lower", "8462-4", "mm[Hg]", "mmHg"],
  ["pulse", "Pulse", "8867-4", "/min", "per minute"],
  ["respiratory_rate", "Breathing rate", "9279-1", "/min", "per minute"],
  ["spo2", "Oxygen level", "2708-6", "%", "%"],
  ["weight_kg", "Weight", "29463-7", "kg", "kg"],
  ["height_cm", "Height", "8302-2", "cm", "cm"],
  ["pain_score", "Pain score", "72514-3", "{score}", "out of 10"],
];

const WORDS = Object.fromEntries(VITALS.map(([, , code, , words]) => [code, words]));

export function noteText(note) {
  const fields = (note.template_snapshot?.sections || []).map((f) => [f.label, note.sections?.[f.key]]);
  const rows = fields.length ? [...fields, ["Notes", note.free_text]] : [["What you said", note.subjective], ["What was found", note.objective], ["Assessment", note.assessment], ["Plan", note.plan], ["Notes", note.free_text]];
  return rows.filter(([, text]) => String(text ?? "").trim()).map(([label, text]) => `${label}: ${String(text).trim()}`).join("\n");
}

/**
 * raw:  { patient, encounters, appointments, triage, diagnoses, notes, allergies, orders (lab), imaging, reports,
 *         addenda, releases, drugs, communications, amendments, conversations }
 * view: portal view (day, setting, clinicNames, fresh, hideSensitive)
 */
export function buildCopy(person, raw, view, { includeNotes = true } = {}) {
  const rules = privacyRules(person, raw, view);
  const drop = (isPrivate) => rules.parentGate && (rules.listUnknown || isPrivate);
  const missing = [];

  const visits = raw.encounters
    .filter((e) => e.status !== "cancelled" && !drop(rules.visitPrivate(e.id)))
    .map((e) => ({
      id: e.id,
      at: e.started_at || e.created_date,
      end: e.ended_at || "",
      open: e.status !== "completed",
      department: e.department || "Outpatient",
      clinician: e.clinician_name || "",
      complaint: e.chief_complaint || "",
      vitals: [
        ...raw.triage.filter((t) => t.encounter_id === e.id).flatMap((t) => (t.observations || []).map((o) => ({ name: o.display, code: o.code, unit: o.unit, words: WORDS[o.code] || o.unit, value: o.value }))),
        ...VITALS.filter(([key]) => Number.isFinite(e.vitals?.[key])).map(([key, name, code, unit, words]) => ({ name, code, unit, words, value: e.vitals[key] })),
      ],
      diagnoses: raw.diagnoses.filter((d) => d.encounter_id === e.id && d.status !== "entered_in_error").map((d) => ({ id: d.id, name: d.display, code: d.code || "", system: d.code_system || "", type: d.type || "", status: d.status || "active", at: d.recorded_at })),
      // An amended note stays in the copy, marked as replaced.
      notes: includeNotes ? raw.notes.filter((n) => n.encounter_id === e.id && ["signed", "amended"].includes(n.status)).map((n) => ({ id: n.id, at: n.signed_at, by: n.signed_by_name || n.author_name || "", version: n.version || 1, replaced: n.status === "amended", text: noteText(n) })) : [],
    }));

  const medicines = raw.drugs
    .filter((d) => !["draft", "cancelled", "rejected"].includes(d.status) && !drop(rules.visitPrivate(d.encounter_id) || PRIVATE_ATC.test(d.atc_code || "")))
    .map((d) => ({ id: d.id, visit: d.encounter_id || "", name: d.drug_name, code: d.atc_code || "", dose: d.dose || [d.dose_value, d.dose_unit].filter(Boolean).join(" "), frequency: d.frequency || "", days: d.duration_days || 0, for: d.indication || "", by: d.signed_by_name || d.prescribed_by_name || "", at: d.signed_at || d.prescribed_at, status: d.status }));

  const byId = (rows) => new Map(rows.map((r) => [r.id, r]));
  const labs = byId(raw.orders);
  const scans = byId(raw.imaging);
  const reports = byId(raw.reports);
  const results = [];
  let waiting = 0;
  for (const row of raw.releases) {
    const order = (row.source === "lab" ? labs : scans).get(row.order_id);
    if (!order || row.status === "withdrawn" || drop(row.sensitive || rules.orderPrivate(order))) continue;
    if (row.status !== "released" || order.status !== "released" || order.entered_in_error) {
      waiting += 1;
      continue;
    }
    const base = { id: row.id, source: row.source, visit: order.encounter_id || "", name: row.name, code: row.code || "", at: order.released_at };
    if (row.source === "lab") results.push({ ...base, value: order.result_value || "", unit: order.result_unit || "", range: order.reference_range || "", flag: order.result_flag || "" });
    else {
      const report = reports.get(order.report_id);
      const extra = raw.addenda.filter((a) => a.report_id === order.report_id).map((a) => `Added later: ${a.body}`);
      results.push({ ...base, text: [report?.findings && `Findings: ${report.findings}`, report?.impression && `Conclusion: ${report.impression}`, report?.recommendation && `Advice: ${report.recommendation}`, ...extra].filter(Boolean).join("\n") });
    }
  }

  // A parent of a teenager gets only the conversations they started themselves.
  const started = new Set(raw.conversations || []);
  const communications = raw.communications
    .filter((c) => !rules.parentGate || (started.has(c.conversation_id) && !c.confidential))
    .map((c) => ({ id: c.id, at: c.sent_at, by: c.author_name, team: c.team_name || "", subject: c.subject || "", question: c.question || "", text: c.body }));
  const amendments = raw.amendments
    .filter((a) => !rules.parentGate || (!!a.encounter_id && !drop(rules.visitPrivate(a.encounter_id))))
    .map((a) => ({ id: a.id, at: a.at, kind: a.kind, about: a.record_label, original: a.original || "", corrected: a.corrected || "", reason: a.reason, statement: a.statement || "", statement_by: a.statement_by || "", by: a.decided_by_name }));

  if (waiting) missing.push(`${waiting} result${waiting === 1 ? " is" : "s are"} not in this copy. Your doctor will talk to you about ${waiting === 1 ? "it" : "them"} first.`);
  if (!includeNotes) missing.push("Visit notes are not in this copy. Ask the records team if you want to know why.");
  if (rules.parentGate) missing.push("Some services for young people are private and are not in this copy.");
  missing.push("Scan pictures and paper records are not in this copy. Ask the hospital if you need them.");

  const p = raw.patient;
  return {
    patient: { id: p.id, mrn: p.mrn, given: p.given_name, family: p.family_name, other: p.other_names || "", sex: p.sex || "unknown", birth_date: (p.birth_date || "").slice(0, 10), phone: p.phone || "", address: [p.address_line, p.city, p.state].filter(Boolean).join(", "), blood_group: p.blood_group || "", kin: [p.next_of_kin_name, p.next_of_kin_relationship, p.next_of_kin_phone].filter(Boolean).join(", ") },
    allergies: raw.allergies.filter((a) => a.verification !== "refuted").map((a) => ({ id: a.id, name: a.nka ? "No known allergies" : a.substance, none: !!a.nka, reaction: a.reaction || "", severity: (a.severity || "").replace(/_/g, " "), confirmed: a.verification === "confirmed", at: a.recorded_at })),
    visits: visits.sort((a, b) => (a.at < b.at ? 1 : -1)),
    medicines: medicines.sort((a, b) => ((a.at || "") < (b.at || "") ? 1 : -1)),
    results: results.sort((a, b) => ((a.at || "") < (b.at || "") ? 1 : -1)),
    communications,
    amendments,
    missing,
    waiting,
  };
}

const MED_STATUS = { active: "active", partially_dispensed: "active", dispensed: "active", completed: "completed", stopped: "stopped" };
const FLAGS = { normal: "N", low: "L", high: "H", critical_low: "LL", critical_high: "HH" };
const base64 = (text) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""));
const drop = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== "" && !(Array.isArray(value) && !value.length)));

export function toFhir(copy, { facility, mark, at }) {
  const subject = { reference: `Patient/${copy.patient.id}` };
  const visit = (id) => (copy.visits.some((v) => v.id === id) ? { reference: `Encounter/${id}` } : undefined);
  const coded = (text, code, system) => drop({ text, coding: code && system ? [{ system, code, display: text }] : undefined });
  const out = [];
  const add = (resourceType, id, fields) => out.push({ resourceType, id, ...drop(fields) });
  const p = copy.patient;

  add("Patient", p.id, {
    identifier: [{ use: "usual", type: { text: "Hospital number" }, value: p.mrn, assigner: { display: facility.name } }],
    name: [{ use: "official", family: p.family, given: [p.given, p.other].filter(Boolean) }],
    gender: p.sex,
    birthDate: p.birth_date,
    telecom: p.phone ? [{ system: "phone", value: p.phone }] : undefined,
    address: p.address ? [{ text: p.address }] : undefined,
  });
  for (const a of copy.allergies) add("AllergyIntolerance", a.id, { patient: subject, code: { text: a.name }, clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical", code: "active" }] }, verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification", code: a.confirmed ? "confirmed" : "unconfirmed" }] }, recordedDate: a.at, reaction: a.reaction ? [{ manifestation: [{ text: a.reaction }] }] : undefined });
  for (const v of copy.visits) {
    add("Encounter", v.id, { status: v.open ? "in-progress" : "finished", class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" }, subject, period: drop({ start: v.at, end: v.end }), serviceType: { text: v.department }, participant: v.clinician ? [{ individual: { display: v.clinician } }] : undefined, reasonCode: v.complaint ? [{ text: v.complaint }] : undefined });
    for (const d of v.diagnoses) {
      const active = ["active", "chronic"].includes(d.status);
      add("Condition", d.id, { subject, encounter: visit(v.id), code: coded(d.name, d.code, /11/.test(d.system) ? "http://id.who.int/icd/release/11/mms" : "http://hl7.org/fhir/sid/icd-10"), clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: active ? "active" : "resolved" }] }, verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-ver-status", code: d.type === "final" ? "confirmed" : d.type === "differential" ? "differential" : "provisional" }] }, recordedDate: d.at });
    }
    for (const [i, o] of v.vitals.entries()) add("Observation", `${v.id}-${i}`, { status: "final", category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "vital-signs" }] }], code: coded(o.name, o.code, "http://loinc.org"), subject, encounter: visit(v.id), effectiveDateTime: v.at, valueQuantity: { value: o.value, unit: o.words, system: "http://unitsofmeasure.org", code: o.unit } });
    for (const n of v.notes) add("DocumentReference", n.id, { status: n.replaced ? "superseded" : "current", type: { text: `Clinical note, version ${n.version}` }, subject, date: n.at, author: n.by ? [{ display: n.by }] : undefined, content: [{ attachment: { contentType: "text/plain; charset=utf-8", data: base64(n.text) } }], context: visit(v.id) ? { encounter: [visit(v.id)] } : undefined });
  }
  for (const m of copy.medicines) add("MedicationRequest", m.id, { status: MED_STATUS[m.status] || "unknown", intent: "order", medicationCodeableConcept: coded(m.name, m.code, "http://www.whocc.no/atc"), subject, encounter: visit(m.visit), authoredOn: m.at, requester: m.by ? { display: m.by } : undefined, reasonCode: m.for ? [{ text: m.for }] : undefined, dosageInstruction: [{ text: [m.dose, m.frequency, m.days && `for ${m.days} days`].filter(Boolean).join(", ") || "As directed" }] });
  for (const r of copy.results) {
    const number = String(r.value ?? "").trim();
    if (r.source === "lab")
      add("Observation", r.id, { status: "final", category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "laboratory" }] }], code: coded(r.name, r.code, "http://loinc.org"), subject, encounter: visit(r.visit), effectiveDateTime: r.at, ...(number !== "" && Number.isFinite(Number(number)) ? { valueQuantity: drop({ value: Number(number), unit: r.unit }) } : { valueString: r.value }), referenceRange: r.range ? [{ text: r.range }] : undefined, interpretation: FLAGS[r.flag] ? [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation", code: FLAGS[r.flag] }] }] : undefined });
    else add("DiagnosticReport", r.id, { status: "final", code: { text: r.name }, subject, encounter: visit(r.visit), issued: r.at, conclusion: r.text });
  }
  for (const c of copy.communications) add("Communication", c.id, { status: "completed", subject, sent: c.at, sender: { display: c.by }, topic: { text: c.subject }, payload: [c.question && { contentString: `Question: ${c.question}` }, { contentString: `Reply: ${c.text}` }].filter(Boolean) });
  for (const a of copy.amendments) {
    const text = a.kind === "amendment" ? `Record said: ${a.original}\nCorrected to: ${a.corrected}\nReason: ${a.reason}` : `Correction not agreed. Reason: ${a.reason}\nStatement by ${a.statement_by}: ${a.statement}`;
    add("DocumentReference", a.id, { status: "current", type: { text: a.kind === "amendment" ? "Amendment to the record" : "Patient's statement" }, description: a.about, subject, date: a.at, author: [{ display: a.by }], content: [{ attachment: { contentType: "text/plain; charset=utf-8", data: base64(text) } }] });
  }
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: at,
    meta: { tag: [{ system: "https://www.hospitalos.com.ng/patient-copy", code: "patient-copy", display: mark }] },
    entry: out.map((resource) => ({ fullUrl: `https://www.hospitalos.com.ng/fhir/${resource.resourceType}/${resource.id}`, resource })),
  };
}
