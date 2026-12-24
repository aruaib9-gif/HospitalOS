// Shared vocabulary for the workforce module. Dependency-free so both the
// server engine and the screens can use the same labels.

export const CERT_LIBRARY = [
  { code: "BLS", name: "Basic life support" },
  { code: "ACLS", name: "Advanced cardiac life support" },
  { code: "PALS", name: "Paediatric advanced life support" },
  { code: "NRP", name: "Neonatal resuscitation programme" },
  { code: "ATLS", name: "Advanced trauma life support" },
  { code: "ICU", name: "Critical care nursing" },
  { code: "EMONC", name: "Emergency obstetric and newborn care" },
  { code: "INFECTION", name: "Infection prevention and control" },
];

export const LEAVE_TYPES = [
  { key: "annual", label: "Annual" },
  { key: "sick", label: "Sick" },
  { key: "maternity", label: "Maternity" },
  { key: "study", label: "Study" },
  { key: "compassionate", label: "Compassionate" },
  { key: "other", label: "Other" },
];

export const SHIFT_KINDS = ["day", "evening", "night", "call", "post_call"];

export const UNIT_TYPES = [
  "ward",
  "icu",
  "theatre",
  "opd",
  "emergency",
  "lab",
  "pharmacy",
  "imaging",
  "other",
];