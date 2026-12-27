import "server-only";
// Reads a whole record for a patient's copy, and prints it.
import { everyRow } from "@/server/hospital/account";
import { buildCopy, toFhir } from "@/lib/portal/copyCore";
import { finish, longDate, sheet } from "@/server/portal/pdf";
import { privateContext } from "@/server/portal/record";

const READS = {
  encounters: ["Encounter", {}],
  appointments: ["Appointment", {}],
  triage: ["TriageAssessment", {}],
  diagnoses: ["Diagnosis", {}],
  notes: ["ClinicalNote", { status: { $in: ["signed", "amended"] } }],
  allergies: ["Allergy", {}],
  orders: ["LabOrder", {}],
  imaging: ["ImagingOrder", {}],
  reports: ["RadiologyReport", { status: "final" }],
  addenda: ["ReportAddendum", {}],
  releases: ["ResultRelease", {}],
  drugs: ["DrugOrder", {}],
  communications: ["ClinicalCommunication", {}],
  amendments: ["RecordAmendment", {}],
};

export async function gatherCopy(portal, person, { includeNotes, writerId }) {
  const { db } = portal;
  const own = { tenant_id: person.tenant_id, patient_id: person.id };
  const [{ view }, patient, conversations, ...rows] = await Promise.all([
    privateContext(portal, person),
    db.Patient.get(person.id),
    everyRow(db.Conversation, { ...own, started_by_id: writerId }),
    ...Object.values(READS).map(([entity, extra]) => everyRow(db[entity], { ...own, ...extra })),
  ]);
  const raw = Object.fromEntries(Object.keys(READS).map((key, i) => [key, rows[i]]));
  return { view, copy: buildCopy(person, { ...raw, patient, conversations: conversations.map((c) => c.id) }, view, { includeNotes }) };
}

export const fhirFile = (copy, options) => Buffer.from(JSON.stringify(toFhir(copy, options))).toString("base64");

export async function copyPdf({ facility, copy, mark }) {
  const page = await sheet({ facility, title: "Copy of my records" });
  const day = (iso) => (iso ? longDate(iso) : "");
  const heading = (text) => {
    page.space(4);
    page.room(24);
    page.text(text, { size: 14, bold: true, gap: 3 });
  };
  const small = (text) => page.text(text, { size: 9.5, gap: 1.5 });
  const p = copy.patient;

  page.row("Name", [p.given, p.other, p.family].filter(Boolean).join(" "));
  page.row("Hospital number", p.mrn);
  if (p.birth_date) page.row("Date of birth", longDate(p.birth_date));
  page.row("Sex", p.sex);
  if (p.blood_group) page.row("Blood group", p.blood_group);
  if (p.phone) page.row("Phone", p.phone);
  if (p.address) page.text(`Address: ${p.address}`);
  if (p.kin) page.text(`Next of kin: ${p.kin}`);
  page.space(3);
  for (const note of copy.missing) page.text(note, { size: 10, gap: 1.5 });

  heading("Allergies");
  if (!copy.allergies.length) page.text("None recorded.");
  for (const a of copy.allergies) page.text([a.name, a.reaction, a.severity].filter(Boolean).join(", "), { gap: 1 });

  heading("Medicines");
  if (!copy.medicines.length) page.text("None recorded.");
  for (const m of copy.medicines) {
    page.text(`${m.name}${m.status === "stopped" ? " (stopped)" : ""}`, { bold: true, gap: 0 });
    small([m.dose, m.frequency, m.days && `for ${m.days} days`, m.for, day(m.at), m.by].filter(Boolean).join(", "));
  }

  heading("Test and scan results");
  if (!copy.results.length) page.text("None to show.");
  for (const r of copy.results) {
    page.text(`${r.name}, ${day(r.at)}`, { bold: true, gap: 0 });
    small(r.source === "lab" ? [`${r.value} ${r.unit}`.trim(), r.range && `normal ${r.range}`, r.flag && r.flag !== "normal" && r.flag.replace(/_/g, " ")].filter(Boolean).join(", ") : r.text);
  }

  heading("Visits");
  if (!copy.visits.length) page.text("None recorded.");
  for (const v of copy.visits) {
    page.room(16);
    page.text(`${day(v.at)}, ${v.department}`, { bold: true, gap: 0 });
    small([v.clinician, v.complaint].filter(Boolean).join(". "));
    if (v.diagnoses.length) small(`Diagnosis: ${v.diagnoses.map((d) => `${d.name}${d.type && d.type !== "final" ? ` (${d.type})` : ""}`).join("; ")}`);
    if (v.vitals.length) small(v.vitals.map((o) => `${o.name} ${o.value} ${o.words}`).join(", "));
    for (const n of v.notes) small(`Note, version ${n.version}${n.replaced ? ", later corrected" : ""}, ${n.by}, ${day(n.at)}\n${n.text}`);
    page.space(2);
  }

  if (copy.communications.length) heading("Messages saved to the record");
  for (const c of copy.communications) {
    page.text(`${c.subject}, ${day(c.at)}`, { bold: true, gap: 0 });
    small([c.question && `Question: ${c.question}`, `${c.by}: ${c.text}`].filter(Boolean).join("\n"));
  }
  if (copy.amendments.length) heading("Corrections and statements");
  for (const a of copy.amendments) {
    page.text(`${a.about}, ${day(a.at)}`, { bold: true, gap: 0 });
    small(a.kind === "amendment" ? `Record said: ${a.original}\nCorrected to: ${a.corrected}\nReason: ${a.reason}\nBy ${a.by}` : `Not changed. Reason: ${a.reason}\nStatement by ${a.statement_by}: ${a.statement}`);
  }
  return finish(page.pdf, mark);
}
