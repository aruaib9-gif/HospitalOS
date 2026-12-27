// Documents a hospital gives a patient. Pure functions, no database.
export const DOCUMENT_KINDS = {
  discharge_summary: "Discharge summary",
  referral_letter: "Referral letter",
  medical_report: "Medical report",
  sick_note: "Sick note",
  fitness_certificate: "Fitness certificate",
};

export const CERTIFICATES = ["sick_note", "fitness_certificate"];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png"];

export const documentValid = (doc, day) => doc.status === "signed" && (!doc.valid_to || doc.valid_to >= day);

// Everything an employer may learn from the QR code, and nothing else.
export const publicCheck = (doc, patientName, day) => ({
  name: patientName,
  date: new Date(doc.signed_at).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }),
  kind: DOCUMENT_KINDS[doc.kind],
  valid: documentValid(doc, day),
});

// The real type, read from the first bytes. A renamed file does not pass.
export function sniffType(bytes) {
  const starts = (...codes) => codes.every((c, i) => bytes[i] === c);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return "";
}

// PDFs that can run something when opened. This is not a virus scan.
export function hasActiveContent(bytes) {
  const text = new TextDecoder("latin1").decode(bytes);
  return /\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA)\b/.test(text);
}
