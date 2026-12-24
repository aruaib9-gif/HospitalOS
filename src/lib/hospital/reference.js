// Coded clinical catalogues. Codes are standard; NAFDAC numbers are deliberately
// left for each facility's verified formulary rather than invented here.

export const ICD10 = [
  { code: "B54", display: "Unspecified malaria" },
  { code: "A09", display: "Infectious gastroenteritis and colitis, unspecified" },
  { code: "J06.9", display: "Acute upper respiratory infection, unspecified" },
  { code: "J18.9", display: "Pneumonia, unspecified organism" },
  { code: "I10", display: "Essential (primary) hypertension" },
  { code: "E11.9", display: "Type 2 diabetes mellitus without complications" },
  { code: "K29.7", display: "Gastritis, unspecified" },
  { code: "N39.0", display: "Urinary tract infection, site not specified" },
  { code: "R50.9", display: "Fever, unspecified" },
  { code: "Z34.9", display: "Supervision of normal pregnancy, unspecified" },
  { code: "M54.5", display: "Low back pain" },
  { code: "H10.9", display: "Conjunctivitis, unspecified" },
  { code: "L30.9", display: "Dermatitis, unspecified" },
  { code: "A15.0", display: "Tuberculosis of lung" },
  { code: "I48.9", display: "Atrial fibrillation and atrial flutter, unspecified" },
];

export const LAB_TESTS = [
  { code: "58410-2", name: "Full blood count", specimen: "Whole blood", unit: "10*3/uL", range: "See differential" },
  { code: "718-7", name: "Haemoglobin", specimen: "Whole blood", unit: "g/dL", range: "12.0–16.0" },
  { code: "2339-0", name: "Random blood glucose", specimen: "Whole blood", unit: "mg/dL", range: "70–140" },
  { code: "2160-0", name: "Creatinine", specimen: "Serum", unit: "mg/dL", range: "0.6–1.2" },
  { code: "2823-3", name: "Potassium", specimen: "Serum", unit: "mmol/L", range: "3.5–5.1" },
  { code: "2951-2", name: "Sodium", specimen: "Serum", unit: "mmol/L", range: "135–145" },
  { code: "1988-5", name: "C-reactive protein", specimen: "Serum", unit: "mg/L", range: "< 5" },
  { code: "4537-7", name: "Erythrocyte sedimentation rate", specimen: "Whole blood", unit: "mm/h", range: "0–20" },
  { code: "24357-6", name: "Urinalysis", specimen: "Urine", unit: "", range: "See report" },
  { code: "6301-6", name: "INR", specimen: "Plasma", unit: "ratio", range: "0.8–1.2" },
  { code: "2571-8", name: "Triglycerides", specimen: "Serum", unit: "mg/dL", range: "< 150" },
  { code: "94500-6", name: "Malaria parasite antigen", specimen: "Whole blood", unit: "", range: "Negative" },
];

export const DRUGS = [
  { drug: "Artemether/Lumefantrine 20/120 mg tablet", generic: "Artemether/Lumefantrine", atc: "P01BF01", form: "Tablet", strength: "20/120 mg" },
  { drug: "Paracetamol 500 mg tablet", generic: "Paracetamol", atc: "N02BE01", form: "Tablet", strength: "500 mg" },
  { drug: "Amoxicillin/Clavulanate 625 mg tablet", generic: "Amoxicillin/Clavulanate", atc: "J01CR02", form: "Tablet", strength: "625 mg" },
  { drug: "Ceftriaxone 1 g injection", generic: "Ceftriaxone", atc: "J01DD04", form: "Injection", strength: "1 g" },
  { drug: "Metronidazole 400 mg tablet", generic: "Metronidazole", atc: "J01XD01", form: "Tablet", strength: "400 mg" },
  { drug: "Ibuprofen 400 mg tablet", generic: "Ibuprofen", atc: "M01AE01", form: "Tablet", strength: "400 mg" },
  { drug: "Omeprazole 20 mg capsule", generic: "Omeprazole", atc: "A02BC01", form: "Capsule", strength: "20 mg" },
  { drug: "Amlodipine 5 mg tablet", generic: "Amlodipine", atc: "C08CA01", form: "Tablet", strength: "5 mg" },
  { drug: "Losartan 50 mg tablet", generic: "Losartan", atc: "C09CA01", form: "Tablet", strength: "50 mg" },
  { drug: "Metformin 500 mg tablet", generic: "Metformin", atc: "A10BA02", form: "Tablet", strength: "500 mg" },
  { drug: "Salbutamol 100 mcg inhaler", generic: "Salbutamol", atc: "R03AC02", form: "Inhaler", strength: "100 mcg" },
  { drug: "Oral rehydration salts sachet", generic: "Oral rehydration salts", atc: "A07CA", form: "Sachet", strength: "20.5 g" },
  { drug: "Ferrous sulphate 200 mg tablet", generic: "Ferrous sulphate", atc: "B03AA07", form: "Tablet", strength: "200 mg" },
  { drug: "Ciprofloxacin 500 mg tablet", generic: "Ciprofloxacin", atc: "J01MA02", form: "Tablet", strength: "500 mg" },
];

export const STAFF_ROLES = [
  { value: "doctor", label: "Doctor" },
  { value: "nurse", label: "Nurse" },
  { value: "lab_scientist", label: "Laboratory scientist" },
  { value: "pharmacist", label: "Pharmacist" },
  { value: "pharmacy_manager", label: "Pharmacy manager" },
  { value: "pharmacy_technician", label: "Pharmacy technician" },
  { value: "records_officer", label: "Records officer" },
  { value: "billing_officer", label: "Billing officer" },
  { value: "privacy_officer", label: "Privacy officer" },
];