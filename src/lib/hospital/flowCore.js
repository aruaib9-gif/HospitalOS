// Patient flow: the decisions. Pure functions with no imports, so the same code
// runs on the server, in the setup screen's explanations and in the tests
// (tests/flow.test.mjs).

export const TERMINAL = new Set(["completed", "skipped", "cancelled"]);
export const LIVE = new Set(["called", "in_service"]);

// perms: any one of these lets a member of staff call patients for the service.
// minutes: starting [median, 80th percentile] until the facility has history.
export const SERVICE_TYPES = {
  registration: { label: "Registration", public: "Registration", minutes: [5, 8], target: 15, perms: ["appointment.checkin"] },
  hmo_verification: { label: "HMO verification", public: "HMO check", minutes: [6, 12], target: 20, perms: ["appointment.checkin", "preauth.request"] },
  payment: { label: "Payment", public: "Payment", minutes: [4, 7], target: 15, perms: ["payment.record"] },
  triage: { label: "Triage", public: "Nurse checks", minutes: [6, 10], target: 15, perms: ["triage.record"] },
  consultation: { label: "Consultation", public: "See the doctor", minutes: [15, 25], target: 60, perms: ["queue.call"] },
  sample_collection: { label: "Sample collection", public: "Blood test", minutes: [5, 9], target: 20, perms: ["sample.collect"] },
  imaging: { label: "Imaging", public: "Scan", minutes: [15, 25], target: 30, perms: ["imaging.perform"] },
  procedure: { label: "Procedure", public: "Treatment", minutes: [20, 35], target: 30, perms: ["opd.write"] },
  review: { label: "Review with doctor", public: "Review with doctor", minutes: [8, 14], target: 30, perms: ["queue.call"] },
  pharmacy: { label: "Pharmacy", public: "Pharmacy", minutes: [7, 12], target: 20, perms: ["rx.dispense", "pharmacy.write"] },
  discharge: { label: "Discharge", public: "Collect documents", minutes: [5, 8], target: 15, perms: ["appointment.checkin", "opd.write"] },
};

export const MODALITY_NAMES = {
  xray: "X-ray",
  ultrasound: "Ultrasound",
  ct: "CT scan",
  mri: "MRI scan",
  mammography: "Mammogram",
  fluoroscopy: "Fluoroscopy",
};

export const PRIORITY_GROUPS = {
  elderly: { label: "Aged 65 and over", points: 60, automatic: true },
  under5: { label: "Children under 5", points: 70, automatic: true },
  pregnant: { label: "Pregnant", points: 80 },
  disability: { label: "Living with a disability", points: 60 },
  staff: { label: "Staff of the facility", points: 20 },
};

export const URGENCY = {
  1: { label: "Red", target: 0 },
  2: { label: "Orange", target: 10 },
  3: { label: "Yellow", target: 60 },
  4: { label: "Green", target: null },
  5: { label: "Blue", target: null },
};

export const DEFAULT_SETTING = {
  payment_mode: "before",
  groups: ["elderly", "under5", "pregnant", "disability"],
  appointment_priority: true,
  overdue_minutes: 30,
  arrival_minutes: 5,
  max_recalls: 2,
  walking_minutes: 3,
  change_minutes: 10,
  sensitive_clinic_ids: [],
  sensitive_imaging: false,
};

const step = (key, service_type, sequence, depends_on = [], label = "") => ({
  key,
  service_type,
  sequence,
  depends_on,
  label: label || SERVICE_TYPES[service_type].label,
});

export const TEMPLATE_LIBRARY = [
  {
    key: "new_opd",
    name: "New OPD patient",
    description: "Default for self-paying and corporate patients seeing a doctor.",
    needs_clinic: true,
    steps: [step("registration", "registration", 10), step("triage", "triage", 20, ["registration"]), step("consult", "consultation", 30, ["triage"])],
  },
  {
    key: "returning_hmo",
    name: "Returning HMO patient",
    description: "Default for HMO patients. Cover is checked alongside triage and never delays the doctor.",
    needs_clinic: true,
    steps: [
      step("registration", "registration", 10),
      step("hmo", "hmo_verification", 15, ["registration"]),
      step("triage", "triage", 20, ["registration"]),
      step("consult", "consultation", 30, ["triage"]),
    ],
  },
  {
    key: "antenatal",
    name: "Antenatal visit",
    description: "Default when the clinic is an antenatal clinic. Marks the patient as pregnant for priority.",
    needs_clinic: true,
    steps: [
      step("registration", "registration", 10),
      step("triage", "triage", 20, ["registration"], "Antenatal checks"),
      step("consult", "consultation", 30, ["triage"], "Antenatal consultation"),
    ],
  },
  {
    key: "pre_employment",
    name: "Pre-employment medical",
    description: "Package payment first, then checks and samples, then the doctor and the certificate.",
    needs_clinic: true,
    steps: [
      step("registration", "registration", 10),
      step("payment", "payment", 15, ["registration"]),
      step("triage", "triage", 20, ["payment"], "Vital signs"),
      step("sample_collection", "sample_collection", 22, ["payment"]),
      step("consult", "consultation", 30, ["triage", "sample_collection"], "Medical examination"),
      step("exit", "discharge", 95, ["consult"], "Collect certificate"),
    ],
  },
  {
    key: "lab_only",
    name: "Lab-only walk-in",
    description: "Payment, then sample collection. No doctor.",
    needs_clinic: false,
    steps: [
      step("registration", "registration", 10),
      step("payment", "payment", 15, ["registration"]),
      step("sample_collection", "sample_collection", 20, ["payment"]),
    ],
  },
];

export const minutesBetween = (from, to) =>
  from ? Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000)) : 0;

// ---------------------------------------------------------------------------
// Priority score
//
//   score = (6 - urgency) x 10,000          clinical band, never crossed
//         + 5,000 when [30] min over target top of the band, nobody waits forever
//         + early-warning score x 20        (at most 180)
//         + priority groups                 (at most 150)
//         + 200 for a punctual booking within 10 min of its slot
//         + 1 per minute waited             (at most 240)
// ---------------------------------------------------------------------------

export function targetFor(serviceType, level) {
  const base = SERVICE_TYPES[serviceType]?.target ?? 30;
  const cap = URGENCY[level]?.target;
  return cap === null || cap === undefined ? base : Math.min(base, cap);
}

export function scoreStep({ journey, step: item, setting, now }) {
  const level = Number(journey.priority_level) || 4;
  const waited = minutesBetween(item.queued_at || item.ready_at, now);
  const totalWait = minutesBetween(item.ready_at, now);
  const target = targetFor(item.service_type, level);
  // A requeued no-show restarts its wait, so lateness is measured from the requeue.
  const overTarget = waited - target;
  const overdue = overTarget >= setting.overdue_minutes;

  const flags = new Set(journey.priority_flags || []);
  if (Number(journey.age_years) >= 65) flags.add("elderly");
  if (journey.age_years !== null && journey.age_years !== undefined && Number(journey.age_years) < 5) flags.add("under5");
  let groups = 0;
  for (const flag of flags) {
    if ((setting.groups || []).includes(flag)) groups += PRIORITY_GROUPS[flag]?.points || 0;
  }

  let booking = 0;
  if (setting.appointment_priority && journey.appointment_at && item.service_type === "consultation") {
    const slot = new Date(journey.appointment_at).getTime();
    const punctual = new Date(journey.arrived_at).getTime() <= slot + 10 * 60_000;
    if (punctual && new Date(now).getTime() >= slot - 10 * 60_000) booking = 200;
  }

  const score =
    (6 - level) * 10_000 +
    (overdue ? 5_000 : 0) +
    Math.min(180, (Number(journey.early_warning_score) || 0) * 20) +
    Math.min(150, groups) +
    booking +
    Math.min(240, waited);
  return { score, overdue, waited, totalWait, target, overTarget };
}

export function rankSteps(steps, journeyById, setting, now) {
  return steps
    .filter((s) => journeyById[s.journey_id])
    .map((s) => ({ step: s, journey: journeyById[s.journey_id], ...scoreStep({ journey: journeyById[s.journey_id], step: s, setting, now }) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(a.step.queued_at).localeCompare(String(b.step.queued_at)) ||
        String(a.step.id).localeCompare(String(b.step.id)),
    );
}

// ---------------------------------------------------------------------------
// Which room may take which step
// ---------------------------------------------------------------------------

export const isWorking = (point) => point.is_active !== false && ["open", "busy"].includes(point.status);

// A shared room delivers only what the person working in it may do: a nurse in a
// "triage and consultation" room is not counted as a free doctor.
export function delivers(point, item) {
  const types = point.current_types?.length ? point.current_types : point.service_types || [];
  if (!types.includes(item.service_type)) return false;
  if (point.branch_id && item.branch_id && point.branch_id !== item.branch_id) return false;
  if (["consultation", "review"].includes(item.service_type) && (point.clinic_ids || []).length && item.clinic_id) {
    return point.clinic_ids.includes(item.clinic_id);
  }
  if (item.service_type === "imaging" && (point.modalities || []).length) {
    return point.modalities.includes(item.modality);
  }
  return true;
}

// A preferred doctor or an assigned room binds only while that doctor or room
// is working; otherwise the patient would wait for somebody who has gone home.
export function eligible(point, item, points) {
  if (!delivers(point, item)) return false;
  if (item.assigned_point_id && item.assigned_point_id !== point.id) {
    const assigned = points.find((p) => p.id === item.assigned_point_id);
    if (assigned && isWorking(assigned)) return false;
  }
  if (item.assigned_point_id === point.id) return true;
  if (item.preferred_staff_id && item.preferred_staff_id !== point.current_staff_id) {
    const onDuty = points.some((p) => isWorking(p) && p.current_staff_id === item.preferred_staff_id && delivers(p, item));
    if (onDuty) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Growing the journey from what actually happened in the clinical modules
// ---------------------------------------------------------------------------

const LAB_DONE = ["released", "cancelled"];
const IMG_DONE = ["released", "cancelled", "not_performed"];
const IMG_TAKEN = ["acquired", "preliminary", "final", "released"];

const friendly = (minutes) =>
  minutes < 60 ? `about ${Math.max(5, Math.round(minutes / 5) * 5)} min` : `about ${Math.round(minutes / 60)} h`;

const timeOf = (iso) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });

const dayOf = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

// The newest step for a base key ("payment", "payment-2"…).
const latestOf = (steps, base) =>
  steps
    .filter((s) => s.key === base || s.key.startsWith(`${base}-`))
    .sort((a, b) => roundOf(b.key) - roundOf(a.key))[0] || null;
const roundOf = (key) => Number(/-(\d+)$/.exec(key)?.[1] || 1);

// A facility that takes no payments here has no cashier to clear the step.
const withoutPayment = (steps) =>
  steps
    .filter((t) => t.service_type !== "payment")
    .map((t) => ({ ...t, depends_on: [...new Set(t.depends_on.flatMap((k) => (k === "payment" ? steps.find((x) => x.key === k)?.depends_on || [] : [k])))] }));

export function deriveSteps({ journey, template: fullTemplate, existing, facts, setting, now }) {
  const template = setting.payment_mode === "none" ? withoutPayment(fullTemplate) : fullTemplate;
  const defs = [];
  const { ticket } = facts;
  const labs = (facts.labs || []).filter((o) => o.status !== "cancelled" && !o.entered_in_error);
  const imaging = (facts.imaging || []).filter(
    (o) =>
      !["cancelled", "not_performed"].includes(o.status) &&
      // Booked for another day: not part of today's visit.
      !(o.status === "scheduled" && o.scheduled_at && dayOf(o.scheduled_at) > dayOf(now)),
  );
  const drugs = (facts.drugs || []).filter((o) => ["active", "partially_dispensed", "dispensed", "completed"].includes(o.status));

  for (const t of template) {
    const def = { ...t, clinic_id: "", modality: "", fixed: true };
    if (t.service_type === "registration") def.done = true;
    if (t.service_type === "triage" && ticket) def.done = ticket.status !== "waiting_triage";
    if (t.service_type === "consultation") {
      def.clinic_id = journey.clinic_id || "";
      def.preferred_staff_id = journey.preferred_staff_id || "";
      if (ticket) {
        def.done = ticket.status === "done";
        def.live = ticket.status === "in_consultation";
      }
    }
    defs.push(def);
  }

  // Adds or continues a demand-driven step. A finished step with new demand
  // starts another round; a step staff skipped is not brought back.
  const add = (base, open, settled, def, { afterSkip = false } = {}) => {
    const latest = latestOf(existing, base);
    const at = defs.findIndex((d) => d.key === base);
    if (!open && !settled) {
      if (latest && !TERMINAL.has(latest.state) && at === -1) defs.push({ ...def, key: latest.key, cancel: true });
      return latest?.key || (at === -1 ? "" : base);
    }
    let key = latest?.key || base;
    if (latest && open && (latest.state === "completed" || latest.state === "cancelled" || (afterSkip && latest.state === "skipped"))) {
      key = `${base}-${roundOf(latest.key) + 1}`;
    }
    const full = { ...def, key, done: !open };
    const same = defs.findIndex((d) => d.key === key);
    if (same === -1) defs.push(full);
    else defs[same] = { ...defs[same], ...full, sequence: defs[same].sequence, label: defs[same].label, depends_on: [...new Set([...defs[same].depends_on, ...(def.depends_on || [])])] };
    return key;
  };

  // --- payment ---
  const invoice = Object.fromEntries((facts.invoices || []).map((i) => [i.id, i]));
  const charged = [...labs, ...imaging, ...drugs].filter((o) => o.invoice_id && invoice[o.invoice_id]);
  const owes = (o) => {
    const i = o.invoice_id && invoice[o.invoice_id];
    return !!i && ["open", "part_paid"].includes(i.status) && Number(i.balance_kobo) > 0;
  };
  const unpaid = setting.payment_mode === "none" ? [] : charged.filter(owes);
  const gated = setting.payment_mode === "before" && Number(journey.priority_level || 4) > 2;
  let payKey = "";
  if (setting.payment_mode !== "none") {
    payKey = add("payment", unpaid.length > 0, charged.some((o) => invoice[o.invoice_id].status === "paid"), {
      service_type: "payment",
      label: SERVICE_TYPES.payment.label,
      sequence: unpaid.some((o) => labs.includes(o) || imaging.includes(o)) ? 45 : 75,
      depends_on: [],
    });
  }
  const gate = (orders) => ({ depends_on: gated && orders.some((o) => unpaid.includes(o)) ? [payKey] : [] });

  // --- samples ---
  const toCollect = labs.filter((o) => ["ordered", "rejected"].includes(o.status));
  const sampleKey = add("sample_collection", toCollect.length > 0, labs.length > toCollect.length, {
    service_type: "sample_collection",
    label: SERVICE_TYPES.sample_collection.label,
    sequence: 50,
    ...gate(toCollect),
  });

  // --- imaging, one step per modality ---
  const imagingKeys = [];
  for (const modality of [...new Set(imaging.map((o) => o.modality))]) {
    const mine = imaging.filter((o) => o.modality === modality);
    const open = mine.filter((o) => !IMG_TAKEN.includes(o.status));
    const pay = gate(open);
    let block = null;
    if (open.some((o) => o.preauth_status === "declined")) block = { code: "hmo_declined", reason: "Please see the front desk about your HMO cover" };
    else if (open.some((o) => o.status === "awaiting_preauth")) block = { code: "hmo", reason: "Waiting for HMO approval" };
    else if (open.some((o) => o.status === "awaiting_approval")) block = { code: "safety", reason: "Waiting for a safety check" };
    else {
      const booked = open.map((o) => o.scheduled_at).filter(Boolean).sort()[0];
      if (booked && new Date(booked).getTime() > new Date(now).getTime() + 15 * 60_000) {
        block = { code: "booked", reason: `Booked for ${timeOf(booked)}`, minutes: minutesBetween(now, booked) };
      }
    }
    imagingKeys.push(
      add(`imaging_${modality}`, open.length > 0, mine.length > open.length, {
        service_type: "imaging",
        label: MODALITY_NAMES[modality] || "Imaging",
        modality,
        sequence: 50,
        ...pay,
        block,
      }),
    );
  }

  // --- review with the doctor who asked for the tests ---
  const consult = existing.find((s) => s.key === "consult");
  const lastReview = latestOf(existing, "review");
  if (template.some((t) => t.key === "consult")) {
    const closedRounds = existing.filter((s) => s.key.startsWith("review") && ["completed", "skipped"].includes(s.state));
    const since = closedRounds.map((s) => s.completed_at).filter(Boolean).sort().pop() || "";
    const relevant = [...labs, ...imaging].filter((o) => String(o.ordered_at || o.requested_at || "") > since);
    if (relevant.length) {
      const waitingLab = relevant.filter((o) => labs.includes(o) && !LAB_DONE.includes(o.status));
      const waitingImg = relevant.filter((o) => imaging.includes(o) && !IMG_DONE.includes(o.status));
      const remaining = [
        ...waitingLab.map((o) => (Number(o.tat_hours) || 1) * 60 - (o.collected_at ? minutesBetween(o.collected_at, now) : 0)),
        ...waitingImg.map((o) => (Number(o.tat_hours) || 2) * 60 - minutesBetween(o.requested_at, now)),
      ];
      const minutes = remaining.length ? Math.max(10, ...remaining) : 0;
      add(
        "review",
        true,
        false,
        {
          service_type: "review",
          label: SERVICE_TYPES.review.label,
          clinic_id: journey.clinic_id || "",
          preferred_staff_id: consult?.staff_id || relevant[0].ordered_by_id || relevant[0].requested_by_id || "",
          sequence: 70,
          depends_on: ["consult", sampleKey, ...imagingKeys].filter(Boolean),
          block: remaining.length
            ? {
                code: "results",
                reason: minutes <= 480 ? `Waiting for test results (${friendly(minutes)})` : "Waiting for test results (may not be ready today)",
                minutes,
              }
            : null,
        },
        { afterSkip: true },
      );
    } else if (lastReview && !TERMINAL.has(lastReview.state)) {
      add("review", false, false, { service_type: "review", label: SERVICE_TYPES.review.label, sequence: 70, depends_on: [] });
    }
  }

  // --- pharmacy ---
  const toDispense = drugs.filter((o) => o.status === "active");
  add("pharmacy", toDispense.length > 0, drugs.length > toDispense.length, {
    service_type: "pharmacy",
    label: SERVICE_TYPES.pharmacy.label,
    sequence: 80,
    ...gate(toDispense),
    depends_on: [...gate(toDispense).depends_on, ...(template.some((t) => t.key === "consult") ? ["consult"] : [])],
  });

  // Demand that disappeared altogether (every order cancelled).
  for (const s of existing) {
    if (TERMINAL.has(s.state) || defs.some((d) => d.key === s.key)) continue;
    // Steps reception added by hand stay until somebody finishes them.
    defs.push({ ...s, cancel: !s.key.startsWith("extra_") });
  }

  // The certificate or discharge desk comes after everything else.
  for (const d of defs) {
    if (d.service_type === "discharge") d.depends_on = defs.filter((x) => x !== d && !x.cancel).map((x) => x.key);
  }
  return resolveStates(defs.sort((a, b) => a.sequence - b.sequence), existing, now);
}

// Turns definitions into the changes to write. A patient who has been called or
// is in a room keeps that state until the work is recorded or staff end it.
export function resolveStates(defs, existing, now) {
  const byKey = Object.fromEntries(existing.map((s) => [s.key, s]));
  const stateOf = {};
  for (const s of existing) if (TERMINAL.has(s.state)) stateOf[s.key] = s.state;
  // Work finished in this same pass releases whatever waits for it, in any order.
  for (const d of defs) if (!stateOf[d.key] && (d.done || d.cancel)) stateOf[d.key] = d.cancel ? "cancelled" : "completed";
  const out = [];

  for (const def of defs) {
    const current = byKey[def.key];
    if (current && TERMINAL.has(current.state)) {
      stateOf[def.key] = current.state;
      continue;
    }
    let state;
    let block = null;
    if (def.cancel) state = "cancelled";
    else if (def.done) state = "completed";
    else if (def.live) state = "in_service";
    else if (current && LIVE.has(current.state)) state = current.state;
    else {
      const held = current?.hold_code && (!current.hold_until || new Date(current.hold_until) > new Date(now));
      const waitingPay = (def.depends_on || []).some((k) => /^payment(-\d+)?$/.test(k) && !TERMINAL.has(stateOf[k]));
      const waitingDeps = (def.depends_on || []).some((k) => k && !TERMINAL.has(stateOf[k]));
      if (def.block && def.block.code !== "results") block = def.block;
      else if (held) {
        block = {
          code: current.hold_code,
          reason:
            current.hold_code === "fasting"
              ? `Fasting required until ${timeOf(current.hold_until)}`
              : "Please wait, a member of staff will advise you",
          minutes: current.hold_until ? minutesBetween(now, current.hold_until) : undefined,
        };
      } else if (waitingPay) block = { code: "payment", reason: "Waiting for payment" };
      else if (def.block) block = def.block;
      state = block ? "blocked" : waitingDeps ? "planned" : "ready";
    }
    stateOf[def.key] = state;

    const next = {
      service_type: def.service_type,
      label: def.label,
      modality: def.modality || "",
      clinic_id: def.clinic_id || "",
      sequence: def.sequence,
      depends_on: (def.depends_on || []).filter(Boolean),
      preferred_staff_id: def.preferred_staff_id || current?.preferred_staff_id || "",
      state,
      blocked_code: block?.code || "",
      blocked_reason: block?.reason || "",
      blocked_minutes: block?.minutes ?? null,
    };
    if (state === "ready" && current?.state !== "ready") {
      next.ready_at = now;
      next.queued_at = now;
    }
    if (state === "completed") next.completed_at = now;
    if (state === "in_service" && !current?.started_at) next.started_at = now;

    if (!current) {
      out.push({ key: def.key, create: next, from: null, to: state });
      continue;
    }
    const patch = {};
    for (const [k, v] of Object.entries(next)) {
      if (JSON.stringify(current[k] ?? (Array.isArray(v) ? [] : v === null ? null : "")) !== JSON.stringify(v)) patch[k] = v;
    }
    if (Object.keys(patch).length) out.push({ key: def.key, id: current.id, patch, from: current.state, to: state, current });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Time estimates
//
//   wait low  = ((ahead x median) + half a service for each busy room) / rooms
//   wait high = the same with the 80th percentile, + 15% for urgent arrivals
//   plus walking time; journey = the longest chain of remaining steps
// ---------------------------------------------------------------------------

export function bandOf(iso) {
  const shifted = new Date(new Date(iso).getTime() + 3_600_000); // Lagos is UTC+1 all year
  return `${shifted.getUTCDay()}-${Math.floor(shifted.getUTCHours() / 3)}`;
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];

export const quantile = (values, p) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return sorted.length ? percentile(sorted, p) : null;
};

export function buildStats(steps) {
  const groups = {};
  for (const s of steps) {
    if (!s.started_at || !s.completed_at) continue;
    const minutes = (new Date(s.completed_at) - new Date(s.started_at)) / 60_000;
    if (minutes < 0.5 || minutes > 240) continue;
    const base = s.service_type;
    for (const key of [base, `${base}|${bandOf(s.started_at)}`, `${base}@${s.service_point_id}`]) (groups[key] ||= []).push(minutes);
  }
  const stats = {};
  for (const [key, values] of Object.entries(groups)) {
    if (values.length < 5) continue;
    stats[key] = [Math.round(quantile(values, 0.5) * 10) / 10, Math.round(quantile(values, 0.8) * 10) / 10, values.length];
  }
  return stats;
}

// Same weekday and time of day first, then any time, then the starting figure.
export function serviceTime(stats, serviceType, now) {
  const s = stats || {};
  return s[`${serviceType}|${bandOf(now)}`] || s[serviceType] || SERVICE_TYPES[serviceType].minutes;
}

export function waitRange({ ahead, busy, rooms, median, p80, level, walking }) {
  if (!rooms) return null;
  const free = Math.max(0, rooms - busy);
  if (ahead < free) return [0, walking + 5];
  const uplift = level > 2 ? 1.15 : 1;
  const queueAhead = ahead - free;
  return [
    (queueAhead * median + busy * median * 0.5) / rooms + walking,
    ((queueAhead * p80 + busy * p80) / rooms) * uplift + walking,
  ];
}

export const roundRange = ([low, high]) => {
  const l = Math.max(0, Math.floor(low / 5) * 5);
  return [l, Math.max(l + 5, Math.ceil(high / 5) * 5)];
};

export const rangeText = (low, high) =>
  high === null || high === undefined ? "" : high >= 120 ? `about ${Math.round((low / 60) * 2) / 2}–${Math.round((high / 60) * 2) / 2} h` : `about ${low}–${high} min`;

// Estimates every open step of every active journey in one pass.
export function estimateAll({ steps, journeys, points, setting, now }) {
  const journeyById = Object.fromEntries(journeys.filter((j) => j.status === "active").map((j) => [j.id, j]));
  const ranked = rankSteps(steps.filter((s) => s.state === "ready"), journeyById, setting, now);
  const stepOut = {};
  const journeyOut = {};
  const overdue = [];
  const walking = Number(setting.walking_minutes) || 0;

  const poolFor = (item) => points.filter((p) => isWorking(p) && delivers(p, item));
  const waitOf = (item, journey, ahead) => {
    const pool = poolFor(item);
    const [median, p80] = serviceTime(setting.stats, item.service_type, now);
    return waitRange({
      ahead,
      busy: pool.filter((p) => p.status === "busy").length,
      rooms: pool.length,
      median,
      p80,
      level: Number(journey.priority_level) || 4,
      walking,
    });
  };
  const sameQueue = (a, b) =>
    a.service_type === b.service_type && (a.branch_id || "") === (b.branch_id || "") && a.modality === b.modality && (a.clinic_id || "") === (b.clinic_id || "");

  for (const [index, row] of ranked.entries()) {
    const ahead = ranked.slice(0, index).filter((r) => sameQueue(r.step, row.step)).length;
    const range = waitOf(row.step, row.journey, ahead);
    stepOut[row.step.id] = { position: ahead + 1, range };
    if (row.overdue) overdue.push(row);
  }

  for (const journey of Object.values(journeyById)) {
    const open = steps.filter((s) => s.journey_id === journey.id && !TERMINAL.has(s.state));
    const finish = {};
    let unknown = false;
    const visit = (item) => {
      if (finish[item.key]) return finish[item.key];
      finish[item.key] = [0, 0]; // guards against a dependency loop
      const before = open.filter((s) => (item.depends_on || []).includes(s.key)).map(visit);
      const start = [Math.max(0, ...before.map((b) => b[0])), Math.max(0, ...before.map((b) => b[1]))];
      const [median, p80] = serviceTime(setting.stats, item.service_type, now);
      if (item.state === "called" || item.state === "in_service") {
        const spent = item.started_at ? minutesBetween(item.started_at, now) : 0;
        return (finish[item.key] = [Math.max(1, median - spent), Math.max(3, p80 - spent)]);
      }
      const queueLength = ranked.filter((r) => sameQueue(r.step, item)).length;
      let range = stepOut[item.id]?.range;
      if (!range) {
        range = waitOf(item, journey, item.state === "ready" ? 0 : queueLength);
        // The queue may have emptied by the time this step is reached.
        if (range) range = [0, range[1]];
        stepOut[item.id] = { position: null, range };
      }
      if (!range) {
        // Nobody can say when a closed desk will open for a patient already
        // waiting at it; for a later step, assume it will have opened.
        if (item.state === "ready") unknown = true;
        range = [0, walking + 5];
      }
      if (item.blocked_minutes > 480) unknown = true;
      const extra = Number(item.blocked_minutes) || 0;
      return (finish[item.key] = [start[0] + extra + range[0] + median, start[1] + extra * 1.25 + range[1] + p80]);
    };
    const ends = open.map(visit);
    journeyOut[journey.id] = !ends.length || unknown ? null : roundRange([Math.max(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))]);
  }
  for (const key of Object.keys(stepOut)) if (stepOut[key].range) stepOut[key].range = roundRange(stepOut[key].range);
  return { stepOut, journeyOut, overdue };
}

// ---------------------------------------------------------------------------
// What a patient may see: friendly names, no test names, no urgency
// ---------------------------------------------------------------------------

export function publicLabel(item, journey, setting) {
  if (item.service_type === "consultation" || item.service_type === "review") {
    if ((setting.sensitive_clinic_ids || []).includes(item.clinic_id)) return item.service_type === "review" ? "Specialist review" : "Specialist consultation";
    return SERVICE_TYPES[item.service_type].public;
  }
  if (item.service_type === "imaging") return setting.sensitive_imaging ? "Scan" : MODALITY_NAMES[item.modality] || "Scan";
  return SERVICE_TYPES[item.service_type]?.public || "Next step";
}

export const nextVisitText = (iso) =>
  iso ? ` Next appointment: ${new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "long" })}, ${timeOf(iso)}.` : "";

export function patientView({ journey, steps, points, setting }) {
  const mine = steps.filter((s) => s.journey_id === journey.id && s.state !== "cancelled").sort((a, b) => a.sequence - b.sequence);
  const pointById = Object.fromEntries(points.map((p) => [p.id, p]));
  const live = mine.find((s) => LIVE.has(s.state));
  const rows = mine.map((s) => {
    const point = pointById[s.service_point_id];
    const isLive = LIVE.has(s.state);
    return {
      key: s.key,
      label: publicLabel(s, journey, setting),
      state: s.state === "completed" ? "done" : s.state === "skipped" ? "skipped" : isLive ? "now" : s.state === "ready" ? "queue" : s.state === "blocked" ? "waiting" : "later",
      called: s.state === "called",
      done_at: s.state === "completed" && s.completed_at ? timeOf(s.completed_at) : "",
      note: s.state === "blocked" ? s.blocked_reason : "",
      position: s.state === "ready" ? s.position ?? null : null,
      wait: s.state === "ready" && s.est_high ? rangeText(s.est_low, s.est_high) : "",
      room: isLive ? point?.name || "" : "",
      floor: isLive ? point?.floor || "" : "",
      directions: isLive ? point?.directions || "" : "",
    };
  });
  let headline;
  if (journey.status === "completed") headline = `Your visit is complete.${nextVisitText(journey.next_appointment_at)}`;
  else if (journey.status !== "active") headline = "This visit has ended. Please ask the front desk if you need help.";
  else if (live?.state === "called") {
    const point = pointById[live.service_point_id];
    headline = point ? `Please go to ${point.name}${point.floor ? `, ${point.floor}` : ""}` : "You are being called. Please go to the desk.";
  } else if (live) headline = "You are being attended to now.";
  else {
    const next = rows.filter((r) => r.state === "queue").sort((a, b) => (a.position || 99) - (b.position || 99))[0];
    const waiting = rows.find((r) => r.state === "waiting");
    headline = next ? (next.position === 1 ? `You are next for: ${next.label}` : next.position ? `You are number ${next.position} for: ${next.label}` : `You are in line for: ${next.label}`) : waiting ? waiting.note : "Please wait, your next step is being arranged.";
  }
  return {
    ticket_number: journey.ticket_number,
    status: journey.status,
    headline,
    called: live?.state === "called",
    left: journey.status === "active" && journey.est_high ? rangeText(journey.est_low, journey.est_high) : "",
    stepped_out: !!journey.stepped_out,
    steps: rows,
  };
}
