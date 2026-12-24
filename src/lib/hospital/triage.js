// Triage decision support: plausibility limits, a 5-level urgency scale and an
// early-warning score. Pure functions, imported by the server gate and by the
// triage screen so the clinician sees exactly what was computed and why.
//
// Nothing here diagnoses. It flags a patient as sicker than the queue order
// implies; a licensed user makes the clinical call.

export const LOINC = "http://loinc.org";

// Each observation maps to a FHIR Observation: code + system + unit (UCUM).
export const OBSERVATIONS = [
  { key: "temperature", code: "8310-5", display: "Body temperature", unit: "Cel", unitLabel: "°C", step: "0.1" },
  { key: "heart_rate", code: "8867-4", display: "Heart rate", unit: "/min", unitLabel: "bpm", step: "1" },
  { key: "resp_rate", code: "9279-1", display: "Respiratory rate", unit: "/min", unitLabel: "/min", step: "1" },
  { key: "spo2", code: "2708-6", display: "Oxygen saturation", unit: "%", unitLabel: "%", step: "1" },
  { key: "systolic", code: "8480-6", display: "Systolic BP", unit: "mm[Hg]", unitLabel: "mmHg", step: "1" },
  { key: "diastolic", code: "8462-4", display: "Diastolic BP", unit: "mm[Hg]", unitLabel: "mmHg", step: "1" },
  { key: "weight", code: "29463-7", display: "Body weight", unit: "kg", unitLabel: "kg", step: "0.1" },
];

export const OBSERVATION_MAP = Object.fromEntries(OBSERVATIONS.map((o) => [o.key, o]));

export function ageBand(ageYears) {
  if (ageYears === null || ageYears === undefined || Number.isNaN(Number(ageYears))) return "adult";
  const age = Number(ageYears);
  if (age < 1 / 12) return "neonate";
  if (age < 1) return "infant";
  if (age < 12) return "child";
  return "adult";
}

// Values outside these limits are data-entry errors, not physiology. The ranges
// are deliberately wide: they catch a temperature typed as 385, not a sick child.
export const PLAUSIBLE = {
  temperature: { neonate: [35, 40.5], infant: [35, 40.5], child: [34.5, 41.5], adult: [34, 42.5] },
  heart_rate: { neonate: [80, 220], infant: [70, 220], child: [50, 200], adult: [30, 220] },
  resp_rate: { neonate: [20, 80], infant: [20, 70], child: [12, 60], adult: [6, 60] },
  spo2: { neonate: [60, 100], infant: [60, 100], child: [50, 100], adult: [50, 100] },
  systolic: { neonate: [40, 120], infant: [50, 140], child: [60, 160], adult: [50, 260] },
  diastolic: { neonate: [20, 90], infant: [20, 100], child: [25, 110], adult: [20, 160] },
  weight: { neonate: [0.4, 6], infant: [1.5, 15], child: [5, 90], adult: [20, 350] },
};

export const URGENCY = [
  { level: 1, label: "red", name: "Immediate" },
  { level: 2, label: "orange", name: "Very urgent" },
  { level: 3, label: "yellow", name: "Urgent" },
  { level: 4, label: "green", name: "Standard" },
  { level: 5, label: "blue", name: "Non-urgent" },
];

export const urgencyFor = (level) => URGENCY.find((u) => u.level === level) || URGENCY[3];

const rangeFor = (key, band) => PLAUSIBLE[key]?.[band] || PLAUSIBLE[key]?.adult;

export function validateObservation(key, value, band) {
  const spec = OBSERVATION_MAP[key];
  if (!spec) return `Unknown observation "${key}".`;
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return `${spec.display} must be a number.`;
  const [lo, hi] = rangeFor(key, band);
  if (n < lo || n > hi) {
    return `${spec.display} ${n} is outside the plausible range (${lo}–${hi} ${spec.unitLabel}). Check the value and re-enter.`;
  }
  return null;
}

function pointsResp(v) {
  if (v <= 8) return 3;
  if (v <= 11) return 1;
  if (v <= 20) return 0;
  if (v <= 24) return 2;
  return 3;
}
function pointsSpo2(v) {
  if (v <= 91) return 3;
  if (v <= 93) return 2;
  if (v <= 95) return 1;
  return 0;
}
function pointsTemp(v) {
  if (v <= 35) return 3;
  if (v <= 36) return 1;
  if (v <= 38) return 0;
  if (v <= 39) return 1;
  return 2;
}
function pointsSystolic(v) {
  if (v <= 90) return 3;
  if (v <= 100) return 2;
  if (v <= 110) return 1;
  if (v <= 219) return 0;
  return 3;
}
function pointsHeartRate(v) {
  if (v <= 40) return 3;
  if (v <= 50) return 1;
  if (v <= 90) return 0;
  if (v <= 110) return 1;
  if (v <= 130) return 2;
  return 3;
}

const RULES = {
  resp_rate: { label: "Respiratory rate", points: pointsResp, unit: "/min" },
  spo2: { label: "Oxygen saturation", points: pointsSpo2, unit: "%" },
  temperature: { label: "Temperature", points: pointsTemp, unit: "°C" },
  systolic: { label: "Systolic BP", points: pointsSystolic, unit: "mmHg" },
  heart_rate: { label: "Heart rate", points: pointsHeartRate, unit: "bpm" },
};

// NEWS-style aggregate. Every input is returned so the screen can show the
// arithmetic, never just a number.
export function earlyWarning(values = {}) {
  const inputs = [];
  let score = 0;
  for (const [key, rule] of Object.entries(RULES)) {
    const raw = values[key];
    if (raw === "" || raw === null || raw === undefined) continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const points = rule.points(n);
    score += points;
    inputs.push({ label: rule.label, value: `${n} ${rule.unit}`, points });
  }
  return { score, inputs };
}

// The score suggests a level; a few single-observation red flags override it.
function levelFromScore(score) {
  if (score >= 7) return 1;
  if (score >= 5) return 2;
  if (score >= 3) return 3;
  return 4;
}

function redFlags(values = {}) {
  const num = (k) => {
    const n = Number(values[k]);
    return Number.isFinite(n) && values[k] !== "" && values[k] !== null ? n : null;
  };
  const spo2 = num("spo2");
  const hr = num("heart_rate");
  const rr = num("resp_rate");
  const sbp = num("systolic");

  if (spo2 !== null && spo2 < 90) return { level: 1, reason: `SpO₂ ${spo2}%` };
  const flags = [];
  if (spo2 !== null && spo2 <= 91) flags.push(`SpO₂ ${spo2}%`);
  if (hr !== null && hr >= 131) flags.push(`HR ${hr}`);
  if (rr !== null && rr >= 25) flags.push(`RR ${rr}`);
  if (sbp !== null && sbp <= 90) flags.push(`SBP ${sbp}`);
  if (flags.length) return { level: 2, reason: flags.join(", ") };
  return null;
}

export function buildObservations(values = {}, band) {
  return OBSERVATIONS.filter((spec) => {
    const v = values[spec.key];
    return v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v));
  }).map((spec) => {
    const n = Number(values[spec.key]);
    const rule = RULES[spec.key];
    return {
      code: spec.code,
      system: LOINC,
      display: spec.display,
      value: n,
      unit: spec.unit,
      abnormal: rule ? rule.points(n) > 0 : false,
    };
  });
}

// One call the server and the screen both use. `chosenLevel` lets the nurse
// upgrade or downgrade; a downgrade below the computed level needs a reason.
export function assessTriage({ ageYears, values = {}, chosenLevel, overrideReason }) {
  const band = ageBand(ageYears);
  const errors = [];

  for (const spec of OBSERVATIONS) {
    const problem = validateObservation(spec.key, values[spec.key], band);
    if (problem) errors.push(problem);
  }

  const age = Number(ageYears);
  const weightGiven = values.weight !== "" && values.weight !== null && values.weight !== undefined;
  if (Number.isFinite(age) && age < 12 && !weightGiven) {
    errors.push("Weight in kilograms is mandatory for a patient under 12 years.");
  }

  const filled = OBSERVATIONS.filter((spec) => {
    const v = values[spec.key];
    return v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v));
  });
  const vitalCount = filled.filter((spec) => spec.key !== "weight").length;
  if (vitalCount < 2) {
    errors.push("Record at least two vital signs before saving triage.");
  }

  const { score, inputs } = earlyWarning(values);
  const flag = redFlags(values);
  let computed = levelFromScore(score);
  if (flag && flag.level < computed) computed = flag.level;

  const requested = Number(chosenLevel) || computed;
  const level = Math.min(5, Math.max(1, requested));

  if (level > computed) {
    const reason = (overrideReason || "").trim();
    if (reason.length < 5) {
      errors.push(
        "You are recording a lower urgency than the vitals suggest. Give a short clinical reason.",
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    band,
    computed,
    level,
    urgency: urgencyFor(level),
    computedUrgency: urgencyFor(computed),
    score,
    inputs,
    redFlag: flag,
    observations: buildObservations(values, band),
  };
}

// A compact object for the encounter's vitals field and for the queue row.
export function vitalSummary(values = {}) {
  const { score } = earlyWarning(values);
  return {
    temperature: values.temperature ?? "",
    heart_rate: values.heart_rate ?? "",
    resp_rate: values.resp_rate ?? "",
    spo2: values.spo2 ?? "",
    systolic: values.systolic ?? "",
    diastolic: values.diastolic ?? "",
    weight: values.weight ?? "",
    early_warning_score: score,
  };
}