// The module registry. Pure data plus dependency resolution, imported by the
// authorisation gate, the plan builder and the catalogue UI, so it must not
// import any server-only module.
//
// The dependency graph is the product's own clinical logic: you cannot dispense
// without a prescription, you cannot claim an HMO without an invoice, and you
// cannot run a laboratory without a patient record to attach results to.

export const MODULE_SEED = [
  {
    code: "records",
    name: "Patient index",
    category: "clinical",
    description: "Registration, the MRN pattern and the patient master index.",
    version: "1.0",
    dependencies: [],
    is_core: false,
    sort_order: 10,
  },
  {
    code: "opd",
    name: "Outpatient",
    category: "clinical",
    description: "Queue, triage, consultation state and the outpatient board.",
    version: "1.0",
    dependencies: ["records"],
    is_core: false,
    sort_order: 20,
  },
  {
    code: "emr",
    name: "Clinical records",
    category: "clinical",
    description: "Vitals, notes, diagnoses, prescriptions and the signed record.",
    version: "1.0",
    dependencies: ["records"],
    is_core: false,
    sort_order: 30,
  },
  {
    code: "lab",
    name: "Laboratory",
    category: "diagnostic",
    description: "Order entry, specimen tracking, result entry and validation.",
    version: "1.0",
    dependencies: ["records", "emr"],
    is_core: false,
    sort_order: 40,
  },
  {
    code: "radiology",
    name: "Radiology & imaging",
    category: "diagnostic",
    description: "Imaging requests, scheduling, safety checks, structured reporting and PACS linkage.",
    version: "1.0",
    dependencies: ["records", "emr"],
    is_core: false,
    sort_order: 45,
  },
  {
    code: "pharmacy",
    name: "Pharmacy",
    category: "clinical",
    description: "Prescribing and dispensing against the clinical record.",
    version: "1.0",
    dependencies: ["records", "emr"],
    is_core: false,
    sort_order: 50,
  },
  {
    code: "billing",
    name: "Billing & deposits",
    category: "finance",
    description: "Tariff, invoices, deposits and payment receipts.",
    version: "1.0",
    dependencies: ["records"],
    is_core: false,
    sort_order: 60,
  },
  {
    code: "claims",
    name: "HMO claims",
    category: "finance",
    description: "UHAMP pre-authorisation, claims and appeals.",
    version: "1.0",
    dependencies: ["records", "billing"],
    is_core: false,
    sort_order: 70,
  },
  {
    code: "audit",
    name: "Audit & privacy",
    category: "privacy",
    description: "The access trail, break-glass review and exports. Never removable.",
    version: "1.0",
    dependencies: [],
    is_core: true,
    sort_order: 80,
  },
];

// Back-compatible shape used by pickers that only need a key and a label.
export const MODULES = MODULE_SEED.map((m) => ({ key: m.code, label: m.name }));

export const MODULE_LABELS = Object.fromEntries(MODULE_SEED.map((m) => [m.code, m.name]));

export const moduleLabel = (code) => MODULE_LABELS[code] || code;

export const CORE_MODULES = MODULE_SEED.filter((m) => m.is_core).map((m) => m.code);

const byCode = (registry) => {
  const map = new Map();
  for (const m of registry || []) {
    const code = m.code || m.key;
    if (code) map.set(code, m);
  }
  return map;
};

// Every module a selection actually needs, following dependencies transitively.
// Used by the gate so a grant can never leave a module without its base.
export function expandModules(codes, registry = MODULE_SEED) {
  const map = byCode(registry);
  const out = new Set(CORE_MODULES);
  const walk = (code, depth = 0) => {
    if (!code || depth > 12 || out.has(code)) return;
    out.add(code);
    for (const dep of map.get(code)?.dependencies || []) walk(dep, depth + 1);
  };
  for (const code of codes || []) walk(code);
  return [...out];
}

// Validation used whenever a plan or a grant is written. Returns plain sentences
// the operator can act on, never a bare code.
export function validateSelection(codes, registry = MODULE_SEED) {
  const map = byCode(registry);
  const chosen = new Set(codes || []);
  const problems = [];

  for (const code of chosen) {
    const module = map.get(code);
    if (!module) {
      problems.push(`"${code}" is not a known module.`);
      continue;
    }
    if (module.status === "retired") {
      problems.push(`${module.name} has been retired and cannot be sold.`);
      continue;
    }
    for (const dep of module.dependencies || []) {
      if (!chosen.has(dep)) {
        problems.push(
          `${module.name} depends on ${moduleLabel(dep)}. Add ${moduleLabel(dep)} as well, or remove ${module.name}.`,
        );
      }
    }
  }

  return { ok: problems.length === 0, problems };
}

// Modules that would break if this one were removed from a selection.
export function dependants(code, codes, registry = MODULE_SEED) {
  const chosen = new Set((codes || []).filter((c) => c !== code));
  const map = byCode(registry);
  const broken = [];
  for (const other of chosen) {
    if ((map.get(other)?.dependencies || []).includes(code)) broken.push(other);
  }
  return broken;
}