// One-off, for facilities set up before rosters used the Departments list.
//
//   npm run migrate:departments              shows what would change, changes nothing
//   npm run migrate:departments -- --apply   makes the changes
//
// 1. Every roster unit becomes a department. It keeps its id, so rosters, shifts, staffing
//    rules, attendance and people's home unit still point at it. When a department with the same
//    name or code already exists, that department takes over the unit's roster settings and
//    everything that pointed at the unit is moved to it.
// 2. Clinics that only name their department are linked to it.
// 3. Appointments, prescriptions and schedules get the new fields' starting values, which
//    reminders and booking look for.
//
// The Unit rows themselves are left as they are. Safe to run again: finished work is skipped.
import { MongoClient } from "mongodb";
import { DEFAULTS } from "../src/server/db/defaults.js";

const REFERS_TO_UNIT = ["AttendanceEvent", "LeaveRequest", "Roster", "RosterAssignment", "ShiftTemplate", "StaffingRequirement", "SwapRequest"];
const NEW_FIELDS = {
  Appointment: ["source", "hold_kind", "hold_expires_at", "waitlist_id", "replaces_id", "deposit_kobo", "late_cancel", "reminded_day", "reminded_hours"],
  Charge: ["package_id", "package_code", "package_name"],
  Department: ["unit_type", "bed_capacity", "required_certifications", "head_staff_id", "head_name"],
  Clinic: ["department_id"],
  DoctorSchedule: ["online"],
  DrugOrder: ["repeatable", "repeat_of"],
  GatewayPayment: ["invoice_ids", "instalment_id", "source", "kind", "received_kobo", "plan", "returned_at", "claimed_at"],
  Payment: ["payer_id", "payer_name", "gateway_id", "gateway_line"],
};

const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

export async function migrateDepartments(db, { apply = false, log = console.log } = {}) {
  const done = { created: 0, merged: 0, references: 0, clinics: 0, unlinked: [], fields: 0 };
  const stamp = () => new Date().toISOString();
  const departments = db.collection("Department");
  const planned = []; // departments this run makes, so a dry run links clinics to them too

  for (const unit of await db.collection("Unit").find({}).toArray()) {
    if (await departments.findOne({ _id: unit._id })) continue;
    const roster = {
      unit_type: unit.unit_type || "other",
      bed_capacity: unit.bed_capacity || 0,
      required_certifications: unit.required_certifications || [],
      head_staff_id: unit.head_staff_id || "",
      head_name: unit.head_name || "",
    };
    const twin = (await departments.find({ tenant_id: unit.tenant_id }).toArray()).find((d) => same(d.name, unit.name) || (unit.code && same(d.code, unit.code)));
    if (!twin) {
      const row = {
        _id: unit._id, id: unit._id, tenant_id: unit.tenant_id, branch_id: unit.branch_id || "", name: unit.name, code: unit.code || "",
        kind: "clinical", status: unit.is_active === false ? "inactive" : "active", ...roster, created_date: unit.created_date || stamp(), updated_date: stamp(),
      };
      log(`new department     ${unit.name}`);
      planned.push(row);
      if (apply) await departments.insertOne(row);
      done.created += 1;
      continue;
    }
    let moved = 0;
    const move = async (name, field) => {
      const query = { tenant_id: unit.tenant_id, [field]: unit._id };
      const named = ["Roster", "ShiftTemplate"].includes(name) ? { unit_name: twin.name } : {};
      moved += apply ? (await db.collection(name).updateMany(query, { $set: { [field]: twin._id, ...named, updated_date: stamp() } })).modifiedCount : await db.collection(name).countDocuments(query);
    };
    for (const name of REFERS_TO_UNIT) await move(name, "unit_id");
    await move("StaffProfile", "home_unit_id");
    // Only the first unit to reach a department sets it up, and never over settings already made.
    const fresh = !twin.migrated_unit_id && (!twin.unit_type || twin.unit_type === "other") && !twin.head_staff_id;
    if (apply && fresh) await departments.updateOne({ _id: twin._id }, { $set: { ...roster, migrated_unit_id: unit._id, updated_date: stamp() } });
    if (moved || fresh) {
      log(`joined department  ${unit.name} -> ${twin.name} (${moved} records moved)`);
      done.merged += 1;
      done.references += moved;
    }
  }

  for (const clinic of await db.collection("Clinic").find({ department_id: { $in: [null, ""] } }).toArray()) {
    const all = [...(await departments.find({ tenant_id: clinic.tenant_id }).toArray()), ...planned.filter((d) => d.tenant_id === clinic.tenant_id)];
    const home = clinic.department && all.find((d) => same(d.name, clinic.department));
    if (!home) {
      done.unlinked.push(clinic.name);
      continue;
    }
    log(`linked clinic      ${clinic.name} -> ${home.name}`);
    if (apply) await db.collection("Clinic").updateOne({ _id: clinic._id }, { $set: { department_id: home._id, updated_date: stamp() } });
    done.clinics += 1;
  }

  for (const [name, fields] of Object.entries(NEW_FIELDS)) {
    for (const field of fields) {
      const query = { [field]: { $exists: false } };
      const n = apply ? (await db.collection(name).updateMany(query, { $set: { [field]: DEFAULTS[name][field] } })).modifiedCount : await db.collection(name).countDocuments(query);
      done.fields += n;
    }
  }
  return done;
}

async function main() {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    // no .env.local: use the environment as is
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("Set MONGODB_URI first.");
    process.exit(1);
  }
  const name = process.env.MONGODB_DB || decodeURIComponent(uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/)?.[1] || "") || "hospitalos";
  const apply = process.argv.includes("--apply");
  const client = await new MongoClient(uri).connect();
  try {
    console.log(apply ? `Changing database "${name}"` : `Dry run on database "${name}": nothing is changed`);
    const done = await migrateDepartments(client.db(name), { apply });
    console.log(`\n${done.created} departments made from units, ${done.merged} units joined to a department, ${done.references} records moved, ${done.clinics} clinics linked, ${done.fields} new fields filled in`);
    if (done.unlinked.length) console.log(`Choose a department on the Clinics page for: ${done.unlinked.join(", ")}`);
    if (!apply) console.log("Run again with --apply to make these changes.");
  } finally {
    await client.close();
  }
}

if (process.argv[1]?.endsWith("migrate-departments.mjs")) await main();
