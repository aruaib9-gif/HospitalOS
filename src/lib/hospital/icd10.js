// ICD-10 subset for the prototype: the codes a Nigerian general outpatient,
// antenatal and occupational health service actually uses day to day.
// This is deliberately a curated subset, NOT the full WHO ICD-10 catalogue
// (~14,000 codes). Production must load the full tabular list or a terminology
// server. Anything not found here is recorded as free text and flagged uncoded
// for HIM review rather than silently invented.

export const ICD10_CODES = [
  { code: "A01.0", display: "Typhoid fever" },
  { code: "A09", display: "Infectious gastroenteritis and colitis, unspecified" },
  { code: "A15.0", display: "Tuberculosis of lung" },
  { code: "A16.2", display: "Tuberculosis of lung, without bacteriological confirmation" },
  { code: "A46", display: "Erysipelas" },
  { code: "A91", display: "Dengue fever" },
  { code: "B20", display: "HIV disease resulting in infectious and parasitic diseases" },
  { code: "B24", display: "Unspecified human immunodeficiency virus [HIV] disease" },
  { code: "B50.9", display: "Plasmodium falciparum malaria, unspecified" },
  { code: "B51.9", display: "Plasmodium vivax malaria, unspecified" },
  { code: "B54", display: "Unspecified malaria" },
  { code: "B34.9", display: "Viral infection, unspecified" },
  { code: "B15.9", display: "Acute hepatitis A without hepatic coma" },
  { code: "B16.9", display: "Acute hepatitis B without delta-agent and without hepatic coma" },
  { code: "B18.1", display: "Chronic viral hepatitis B without delta-agent" },
  { code: "C53.9", display: "Malignant neoplasm of cervix uteri, unspecified" },
  { code: "D50.9", display: "Iron deficiency anaemia, unspecified" },
  { code: "D64.9", display: "Anaemia, unspecified" },
  { code: "E03.9", display: "Hypothyroidism, unspecified" },
  { code: "E10.9", display: "Type 1 diabetes mellitus without complications" },
  { code: "E11.9", display: "Type 2 diabetes mellitus without complications" },
  { code: "E11.65", display: "Type 2 diabetes mellitus with hyperglycaemia" },
  { code: "E66.9", display: "Obesity, unspecified" },
  { code: "E86", display: "Volume depletion" },
  { code: "E87.6", display: "Hypokalaemia" },
  { code: "F32.9", display: "Depressive episode, unspecified" },
  { code: "F41.1", display: "Generalised anxiety disorder" },
  { code: "F10.2", display: "Alcohol dependence syndrome" },
  { code: "G40.9", display: "Epilepsy, unspecified" },
  { code: "G43.9", display: "Migraine, unspecified" },
  { code: "H10.9", display: "Conjunctivitis, unspecified" },
  { code: "H25.9", display: "Senile cataract, unspecified" },
  { code: "H66.9", display: "Otitis media, unspecified" },
  { code: "I10", display: "Essential (primary) hypertension" },
  { code: "I11.9", display: "Hypertensive heart disease without heart failure" },
  { code: "I20.9", display: "Angina pectoris, unspecified" },
  { code: "I21.9", display: "Acute myocardial infarction, unspecified" },
  { code: "I25.9", display: "Chronic ischaemic heart disease, unspecified" },
  { code: "I48.9", display: "Atrial fibrillation and atrial flutter, unspecified" },
  { code: "I50.9", display: "Heart failure, unspecified" },
  { code: "I63.9", display: "Cerebral infarction, unspecified" },
  { code: "I64", display: "Stroke, not specified as haemorrhage or infarction" },
  { code: "J00", display: "Acute nasopharyngitis (common cold)" },
  { code: "J02.9", display: "Acute pharyngitis, unspecified" },
  { code: "J03.9", display: "Acute tonsillitis, unspecified" },
  { code: "J06.9", display: "Acute upper respiratory infection, unspecified" },
  { code: "J18.9", display: "Pneumonia, unspecified organism" },
  { code: "J20.9", display: "Acute bronchitis, unspecified" },
  { code: "J30.4", display: "Allergic rhinitis, unspecified" },
  { code: "J44.9", display: "Chronic obstructive pulmonary disease, unspecified" },
  { code: "J45.9", display: "Asthma, unspecified" },
  { code: "K21.9", display: "Gastro-oesophageal reflux disease without oesophagitis" },
  { code: "K25.9", display: "Gastric ulcer, unspecified as acute or chronic" },
  { code: "K29.7", display: "Gastritis, unspecified" },
  { code: "K30", display: "Functional dyspepsia" },
  { code: "K35.8", display: "Acute appendicitis, other and unspecified" },
  { code: "K40.9", display: "Unilateral or unspecified inguinal hernia, without obstruction" },
  { code: "K59.0", display: "Constipation" },
  { code: "K80.2", display: "Calculus of gallbladder without cholecystitis" },
  { code: "L03.9", display: "Cellulitis, unspecified" },
  { code: "L30.9", display: "Dermatitis, unspecified" },
  { code: "M54.2", display: "Cervicalgia" },
  { code: "M54.5", display: "Low back pain" },
  { code: "M79.1", display: "Myalgia" },
  { code: "M17.9", display: "Gonarthrosis (knee osteoarthritis), unspecified" },
  { code: "N39.0", display: "Urinary tract infection, site not specified" },
  { code: "N18.9", display: "Chronic kidney disease, unspecified" },
  { code: "N20.0", display: "Calculus of kidney" },
  { code: "N30.0", display: "Acute cystitis" },
  { code: "N80.9", display: "Endometriosis, unspecified" },
  { code: "N83.2", display: "Other and unspecified ovarian cysts" },
  { code: "N91.2", display: "Amenorrhoea, unspecified" },
  { code: "N94.6", display: "Dysmenorrhoea, unspecified" },
  { code: "O20.9", display: "Haemorrhage in early pregnancy, unspecified" },
  { code: "O26.9", display: "Pregnancy-related condition, unspecified" },
  { code: "O47.9", display: "False labour, unspecified" },
  { code: "O80", display: "Single spontaneous delivery" },
  { code: "P07.3", display: "Other preterm infants" },
  { code: "R05", display: "Cough" },
  { code: "R07.9", display: "Chest pain, unspecified" },
  { code: "R10.4", display: "Other and unspecified abdominal pain" },
  { code: "R11.2", display: "Nausea with vomiting, unspecified" },
  { code: "R42", display: "Dizziness and giddiness" },
  { code: "R50.9", display: "Fever, unspecified" },
  { code: "R51", display: "Headache" },
  { code: "R53", display: "Malaise and fatigue" },
  { code: "S06.0", display: "Concussion" },
  { code: "S52.5", display: "Fracture of lower end of radius" },
  { code: "T78.4", display: "Allergy, unspecified" },
  { code: "W54", display: "Bitten or struck by dog" },
  { code: "X20", display: "Contact with venomous snakes and lizards" },
  { code: "Z00.0", display: "General medical examination" },
  { code: "Z32.1", display: "Pregnancy confirmed" },
  { code: "Z34.9", display: "Supervision of normal pregnancy, unspecified" },
  { code: "Z71.3", display: "Dietary counselling and surveillance" },
];

const norm = (v) => (v || "").toLowerCase().trim();

export function searchIcd10(query, limit = 12) {
  const q = norm(query);
  if (!q) return ICD10_CODES.slice(0, limit);
  const starts = [];
  const contains = [];
  for (const entry of ICD10_CODES) {
    const code = norm(entry.code);
    const display = norm(entry.display);
    if (code.startsWith(q) || display.startsWith(q)) starts.push(entry);
    else if (code.includes(q) || display.includes(q)) contains.push(entry);
  }
  return [...starts, ...contains].slice(0, limit);
}

export function icd10ByCode(code) {
  const c = norm(code);
  return ICD10_CODES.find((entry) => norm(entry.code) === c) || null;
}