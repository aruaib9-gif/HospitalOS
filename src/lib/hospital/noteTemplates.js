// Note templates. The seed is the shipped set; a facility's saved templates
// live in the NoteTemplate entity and override these by code. A signed note
// stores the field list it was written with (template_snapshot), so adding a
// field later never changes how an old note renders.

export const TEMPLATE_SEED = [
  {
    code: "general_opd",
    name: "General outpatient",
    specialty: "General practice",
    version: 1,
    sections: [
      { key: "pc", label: "Presenting complaint", kind: "textarea", rows: 2 },
      { key: "hpc", label: "History of presenting complaint", kind: "textarea", rows: 3 },
      { key: "pmh", label: "Past medical history", kind: "textarea", rows: 2 },
      { key: "drug_hx", label: "Drug history", kind: "textarea", rows: 2 },
      {
        key: "allergy_review",
        label: "Allergy review",
        kind: "select",
        options: [
          "Reviewed — no known allergies",
          "Reviewed — allergies documented",
          "Patient unable to confirm",
        ],
      },
      { key: "fhx", label: "Family history", kind: "textarea", rows: 2 },
      { key: "shx", label: "Social history", kind: "textarea", rows: 2 },
      { key: "ros", label: "Systems review", kind: "textarea", rows: 2 },
      { key: "exam", label: "Examination findings", kind: "textarea", rows: 3 },
      { key: "assessment", label: "Assessment", kind: "textarea", rows: 3 },
      { key: "plan", label: "Plan", kind: "textarea", rows: 3 },
    ],
  },
  {
    code: "antenatal",
    name: "Antenatal visit",
    specialty: "Obstetrics",
    version: 1,
    sections: [
      { key: "lmp", label: "Last menstrual period", kind: "text" },
      { key: "edd", label: "Expected date of delivery", kind: "text" },
      { key: "gravida", label: "Gravida", kind: "text" },
      { key: "para", label: "Para", kind: "text" },
      { key: "anc_visits", label: "Antenatal visits so far", kind: "text" },
      { key: "bp", label: "Blood pressure", kind: "text" },
      { key: "fundal_height", label: "Fundal height (cm)", kind: "text" },
      { key: "fetal_heart", label: "Fetal heart rate (bpm)", kind: "text" },
      {
        key: "presentation",
        label: "Presentation",
        kind: "select",
        options: ["Cephalic", "Breech", "Transverse", "Not assessed"],
      },
      { key: "complaints", label: "Complaints this visit", kind: "textarea", rows: 2 },
      { key: "assessment", label: "Assessment", kind: "textarea", rows: 2 },
      { key: "plan", label: "Plan", kind: "textarea", rows: 2 },
    ],
  },
  {
    code: "occupational_health",
    name: "Occupational health review",
    specialty: "Occupational medicine",
    version: 1,
    sections: [
      { key: "employer", label: "Employer", kind: "text" },
      { key: "job_role", label: "Job role", kind: "text" },
      { key: "hazards", label: "Exposures and hazards", kind: "textarea", rows: 2 },
      { key: "ppe", label: "PPE in use", kind: "text" },
      { key: "screening", label: "Screening performed", kind: "textarea", rows: 2 },
      { key: "findings", label: "Findings", kind: "textarea", rows: 3 },
      {
        key: "fitness",
        label: "Fitness for duty",
        kind: "select",
        options: ["Fit", "Fit with restrictions", "Temporarily unfit", "Permanently unfit"],
      },
      { key: "restrictions", label: "Restrictions and recommendations", kind: "textarea", rows: 2 },
      { key: "assessment", label: "Assessment", kind: "textarea", rows: 2 },
      { key: "plan", label: "Plan", kind: "textarea", rows: 2 },
    ],
  },
];

export const seedTemplate = (code) => TEMPLATE_SEED.find((t) => t.code === code) || TEMPLATE_SEED[0];

// A saved facility template wins over the seed of the same code.
export function resolveTemplates(saved = []) {
  const byCode = new Map(TEMPLATE_SEED.map((t) => [t.code, t]));
  for (const row of saved) {
    if (!row?.code) continue;
    byCode.set(row.code, {
      code: row.code,
      name: row.name,
      specialty: row.specialty || "",
      version: row.version || 1,
      sections: Array.isArray(row.sections) ? row.sections : [],
      is_active: row.is_active !== false,
    });
  }
  return [...byCode.values()].filter((t) => t.is_active !== false);
}