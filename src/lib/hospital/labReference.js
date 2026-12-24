// Laboratory reference data. Dependency-free so the browser can label sections
// and show a tube type without importing server code. Ranges are seeded per
// facility and are editable records; these are the defaults for a Nigerian
// general hospital.

export const LAB_SECTIONS = [
  { key: "haematology", label: "Haematology" },
  { key: "chemistry", label: "Chemistry" },
  { key: "microbiology", label: "Microbiology" },
  { key: "parasitology", label: "Parasitology" },
  { key: "serology", label: "Serology" },
  { key: "urinalysis", label: "Urinalysis" },
];

export const sectionLabel = (key) =>
  LAB_SECTIONS.find((s) => s.key === key)?.label || key || "Laboratory";

export const REJECTION_REASONS = [
  { value: "haemolysed", label: "Haemolysed" },
  { value: "unlabelled", label: "Unlabelled / mislabelled" },
  { value: "insufficient", label: "Insufficient sample" },
  { value: "clotted", label: "Clotted" },
  { value: "wrong_container", label: "Wrong container" },
  { value: "other", label: "Other (state below)" },
];

export const FLAG_TONE = {
  normal: "success",
  low: "warning",
  high: "warning",
  critical_low: "danger",
  critical_high: "danger",
};

export const FLAG_LABEL = {
  normal: "Normal",
  low: "L",
  high: "H",
  critical_low: "LL",
  critical_high: "HH",
};

export const isCriticalFlag = (flag) => flag === "critical_low" || flag === "critical_high";

export const LAB_TESTS_SEED = [
  { loinc_code: "58410-2", name: "Full blood count", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "", result_kind: "text", tat_hours: 4, price_kobo: 350000, sort_order: 10 },
  { loinc_code: "718-7", name: "Haemoglobin", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "g/dL", result_kind: "numeric", tat_hours: 2, price_kobo: 100000, sort_order: 20 },
  { loinc_code: "4544-3", name: "Haematocrit", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "%", result_kind: "numeric", tat_hours: 2, price_kobo: 80000, sort_order: 30 },
  { loinc_code: "789-8", name: "Red cell count", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "10*6/uL", result_kind: "numeric", tat_hours: 2, price_kobo: 80000, sort_order: 40 },
  { loinc_code: "6690-2", name: "White cell count", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "10*3/uL", result_kind: "numeric", tat_hours: 2, price_kobo: 80000, sort_order: 50 },
  { loinc_code: "777-3", name: "Platelet count", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "10*3/uL", result_kind: "numeric", tat_hours: 2, price_kobo: 80000, sort_order: 60 },
  { loinc_code: "30341-2", name: "Erythrocyte sedimentation rate", section: "haematology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "mm/h", result_kind: "numeric", tat_hours: 4, price_kobo: 120000, sort_order: 70 },
  { loinc_code: "6301-6", name: "INR (prothrombin time ratio)", section: "haematology", specimen: "Plasma", container: "Citrate (light blue)", unit: "ratio", result_kind: "numeric", tat_hours: 2, price_kobo: 200000, sort_order: 80 },
  { loinc_code: "2339-0", name: "Random blood glucose", section: "chemistry", specimen: "Whole blood", container: "Fluoride oxalate (grey)", unit: "mg/dL", result_kind: "numeric", tat_hours: 1, price_kobo: 80000, sort_order: 110 },
  { loinc_code: "1558-6", name: "Fasting blood glucose", section: "chemistry", specimen: "Whole blood", container: "Fluoride oxalate (grey)", unit: "mg/dL", result_kind: "numeric", tat_hours: 1, price_kobo: 80000, sort_order: 120 },
  { loinc_code: "2160-0", name: "Creatinine", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 3, price_kobo: 150000, sort_order: 130 },
  { loinc_code: "3094-0", name: "Urea", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 3, price_kobo: 120000, sort_order: 140 },
  { loinc_code: "2823-3", name: "Potassium", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mmol/L", result_kind: "numeric", tat_hours: 3, price_kobo: 120000, sort_order: 150 },
  { loinc_code: "2951-2", name: "Sodium", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mmol/L", result_kind: "numeric", tat_hours: 3, price_kobo: 120000, sort_order: 160 },
  { loinc_code: "17861-6", name: "Calcium", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 3, price_kobo: 130000, sort_order: 170 },
  { loinc_code: "1742-6", name: "Alanine aminotransferase (ALT)", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "U/L", result_kind: "numeric", tat_hours: 4, price_kobo: 150000, sort_order: 180 },
  { loinc_code: "1920-8", name: "Aspartate aminotransferase (AST)", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "U/L", result_kind: "numeric", tat_hours: 4, price_kobo: 150000, sort_order: 190 },
  { loinc_code: "1975-2", name: "Bilirubin, total", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 4, price_kobo: 150000, sort_order: 200 },
  { loinc_code: "2093-3", name: "Cholesterol, total", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 6, price_kobo: 180000, sort_order: 210 },
  { loinc_code: "2571-8", name: "Triglycerides", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/dL", result_kind: "numeric", tat_hours: 6, price_kobo: 180000, sort_order: 220 },
  { loinc_code: "1988-5", name: "C-reactive protein", section: "chemistry", specimen: "Serum", container: "Serum separator (gold)", unit: "mg/L", result_kind: "numeric", tat_hours: 4, price_kobo: 200000, sort_order: 230 },
  { loinc_code: "94500-6", name: "Malaria parasite antigen (RDT)", section: "parasitology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "", result_kind: "coded", tat_hours: 1, price_kobo: 100000, sort_order: 310 },
  { loinc_code: "32700-7", name: "Malaria parasite film (thick/thin)", section: "parasitology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "", result_kind: "text", tat_hours: 3, price_kobo: 80000, sort_order: 320 },
  { loinc_code: "625-4", name: "Stool microscopy", section: "parasitology", specimen: "Stool", container: "Stool container", unit: "", result_kind: "text", tat_hours: 4, price_kobo: 80000, sort_order: 330 },
  { loinc_code: "24357-6", name: "Urinalysis (dipstick)", section: "urinalysis", specimen: "Urine", container: "Universal container", unit: "", result_kind: "text", tat_hours: 1, price_kobo: 80000, sort_order: 410 },
  { loinc_code: "2106-3", name: "Urine pregnancy test (hCG)", section: "urinalysis", specimen: "Urine", container: "Universal container", unit: "", result_kind: "coded", tat_hours: 1, price_kobo: 80000, sort_order: 420 },
  { loinc_code: "600-7", name: "Blood culture", section: "microbiology", specimen: "Whole blood", container: "Blood culture bottle", unit: "", result_kind: "text", tat_hours: 120, price_kobo: 600000, sort_order: 510 },
  { loinc_code: "6460-0", name: "Sputum AFB (Ziehl-Neelsen)", section: "microbiology", specimen: "Sputum", container: "Sputum container", unit: "", result_kind: "text", tat_hours: 24, price_kobo: 150000, sort_order: 520 },
  { loinc_code: "20507-0", name: "Widal test (Salmonella agglutinins)", section: "serology", specimen: "Serum", container: "Serum separator (gold)", unit: "", result_kind: "text", tat_hours: 24, price_kobo: 200000, sort_order: 610 },
  { loinc_code: "75622-1", name: "HIV screening (rapid)", section: "serology", specimen: "Whole blood", container: "EDTA (lavender)", unit: "", result_kind: "coded", tat_hours: 1, price_kobo: 150000, sort_order: 620 },
  { loinc_code: "5196-1", name: "Hepatitis B surface antigen", section: "serology", specimen: "Serum", container: "Serum separator (gold)", unit: "", result_kind: "coded", tat_hours: 4, price_kobo: 180000, sort_order: 630 },
  { loinc_code: "16128-1", name: "Hepatitis C antibody", section: "serology", specimen: "Serum", container: "Serum separator (gold)", unit: "", result_kind: "coded", tat_hours: 4, price_kobo: 200000, sort_order: 640 },
];

export const LAB_PANELS_SEED = [
  { code: "EUCR", name: "Electrolytes, urea & creatinine", test_codes: ["2823-3", "2951-2", "3094-0", "2160-0"], sort_order: 10 },
  { code: "LFT", name: "Liver function test", test_codes: ["1742-6", "1920-8", "1975-2"], sort_order: 20 },
  { code: "FEVER", name: "Fever screen", test_codes: ["94500-6", "20507-0", "58410-2"], sort_order: 30 },
  { code: "ANAEMIA", name: "Anaemia work-up", test_codes: ["718-7", "789-8", "4544-3", "30341-2"], sort_order: 40 },
  { code: "ANC", name: "Antenatal booking panel", test_codes: ["718-7", "75622-1", "5196-1", "16128-1", "24357-6"], sort_order: 50 },
  { code: "DM", name: "Diabetes monitoring", test_codes: ["1558-6", "2339-0", "2160-0"], sort_order: 60 },
  { code: "LIPID", name: "Lipid profile", test_codes: ["2093-3", "2571-8"], sort_order: 70 },
];

export const LAB_RANGES_SEED = [
  { loinc_code: "718-7", sex: "female", age_min: 12, low: 12, high: 15.5, critical_low: 7, critical_high: 20, unit: "g/dL", label: "12.0–15.5 g/dL (adult female)" },
  { loinc_code: "718-7", sex: "male", age_min: 12, low: 13.5, high: 17.5, critical_low: 7, critical_high: 20, unit: "g/dL", label: "13.5–17.5 g/dL (adult male)" },
  { loinc_code: "718-7", sex: "any", age_min: 0, age_max: 12, low: 11, high: 14, critical_low: 6, critical_high: 20, unit: "g/dL", label: "11.0–14.0 g/dL (child)" },
  { loinc_code: "4544-3", sex: "female", age_min: 12, low: 36, high: 46, unit: "%", label: "36–46 % (adult female)" },
  { loinc_code: "4544-3", sex: "male", age_min: 12, low: 41, high: 53, unit: "%", label: "41–53 % (adult male)" },
  { loinc_code: "789-8", sex: "female", age_min: 12, low: 3.8, high: 4.8, unit: "10*6/uL", label: "3.8–4.8 10*6/uL (adult female)" },
  { loinc_code: "789-8", sex: "male", age_min: 12, low: 4.5, high: 5.9, unit: "10*6/uL", label: "4.5–5.9 10*6/uL (adult male)" },
  { loinc_code: "6690-2", sex: "any", age_min: 0, age_max: 12, low: 5, high: 15, critical_low: 1.5, critical_high: 30, unit: "10*3/uL", label: "5.0–15.0 10*3/uL (child)" },
  { loinc_code: "6690-2", sex: "any", age_min: 12, low: 4, high: 11, critical_low: 1.5, critical_high: 30, unit: "10*3/uL", label: "4.0–11.0 10*3/uL" },
  { loinc_code: "777-3", sex: "any", low: 150, high: 450, critical_low: 50, critical_high: 1000, unit: "10*3/uL", label: "150–450 10*3/uL" },
  { loinc_code: "30341-2", sex: "female", low: 0, high: 20, unit: "mm/h", label: "0–20 mm/h (female)" },
  { loinc_code: "30341-2", sex: "male", low: 0, high: 15, unit: "mm/h", label: "0–15 mm/h (male)" },
  { loinc_code: "6301-6", sex: "any", low: 0.8, high: 1.2, critical_high: 5, unit: "ratio", label: "0.8–1.2" },
  { loinc_code: "2339-0", sex: "any", low: 70, high: 140, critical_low: 40, critical_high: 400, unit: "mg/dL", label: "70–140 mg/dL" },
  { loinc_code: "1558-6", sex: "any", low: 70, high: 100, critical_low: 40, critical_high: 400, unit: "mg/dL", label: "70–100 mg/dL (fasting)" },
  { loinc_code: "2160-0", sex: "female", low: 0.5, high: 1.1, critical_high: 5, unit: "mg/dL", label: "0.5–1.1 mg/dL (female)" },
  { loinc_code: "2160-0", sex: "male", low: 0.6, high: 1.3, critical_high: 5, unit: "mg/dL", label: "0.6–1.3 mg/dL (male)" },
  { loinc_code: "3094-0", sex: "any", low: 15, high: 45, critical_high: 100, unit: "mg/dL", label: "15–45 mg/dL" },
  { loinc_code: "2823-3", sex: "any", low: 3.5, high: 5.1, critical_low: 2.5, critical_high: 6.5, unit: "mmol/L", label: "3.5–5.1 mmol/L" },
  { loinc_code: "2951-2", sex: "any", low: 135, high: 145, critical_low: 120, critical_high: 160, unit: "mmol/L", label: "135–145 mmol/L" },
  { loinc_code: "17861-6", sex: "any", low: 8.5, high: 10.5, critical_low: 6.5, critical_high: 13, unit: "mg/dL", label: "8.5–10.5 mg/dL" },
  { loinc_code: "1742-6", sex: "any", low: 7, high: 56, critical_high: 500, unit: "U/L", label: "7–56 U/L" },
  { loinc_code: "1920-8", sex: "any", low: 10, high: 40, critical_high: 500, unit: "U/L", label: "10–40 U/L" },
  { loinc_code: "1975-2", sex: "any", low: 0.2, high: 1.2, critical_high: 15, unit: "mg/dL", label: "0.2–1.2 mg/dL" },
  { loinc_code: "2093-3", sex: "any", high: 200, unit: "mg/dL", label: "< 200 mg/dL" },
  { loinc_code: "2571-8", sex: "any", high: 150, unit: "mg/dL", label: "< 150 mg/dL" },
  { loinc_code: "1988-5", sex: "any", high: 5, critical_high: 200, unit: "mg/L", label: "< 5 mg/L" },
  { loinc_code: "58410-2", sex: "any", unit: "", label: "See differential report" },
  { loinc_code: "94500-6", sex: "any", unit: "", label: "Negative" },
  { loinc_code: "32700-7", sex: "any", unit: "", label: "No parasites seen" },
  { loinc_code: "625-4", sex: "any", unit: "", label: "No ova or cysts seen" },
  { loinc_code: "24357-6", sex: "any", unit: "", label: "See report" },
  { loinc_code: "2106-3", sex: "any", unit: "", label: "Negative" },
  { loinc_code: "600-7", sex: "any", unit: "", label: "No growth after 5 days" },
  { loinc_code: "6460-0", sex: "any", unit: "", label: "No AFB seen" },
  { loinc_code: "20507-0", sex: "any", unit: "", label: "Titre < 1:80" },
  { loinc_code: "75622-1", sex: "any", unit: "", label: "Non-reactive" },
  { loinc_code: "5196-1", sex: "any", unit: "", label: "Negative" },
  { loinc_code: "16128-1", sex: "any", unit: "", label: "Negative" },
];