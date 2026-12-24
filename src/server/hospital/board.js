import "server-only";
import { defineAction, requireUser } from "@/server/action";
import { asList, authorize } from "@/server/hospital/access";
import { ageFrom, patientName, waitLabel } from "@/lib/hospital/format";

const EMPTY_COUNTS = { waiting: 0, inConsultation: 0, resultsPending: 0, pharmacyQueue: 0 };

export const getBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff, tenant, actor } = await authorize(db, context.user, { action: "patient.read" });

    const can = (key) => actor.permissions.has(key);
    const caps = {
      opd: can("opd.view"),
      records: can("records.view"),
      lab: can("lab.view"),
      pharmacy: can("pharmacy.view"),
      audit: can("audit.read"),
    };

    const header = {
      facility: tenant.name,
      facilityType: tenant.facility_type,
      status: tenant.status,
      clinician: staff.full_name,
      roleLabel: staff.role_label,
    };

    if (!caps.opd) {
      return { caps, header, queue: [], counts: EMPTY_COUNTS, medianWait: "—", attention: [], activity: [] };
    }

    // Every operational list is branch-scoped for a user who is not group-level.
    const scope = { tenant_id: staff.tenant_id };
    if (actor.branchIds) scope.branch_id = { $in: actor.branchIds };

    const open = asList(
      await db.Encounter.filter(
        { ...scope, status: { $in: ["waiting", "in_consultation", "awaiting_results"] } },
        { sort: "created_date", limit: 60 },
      ),
    );

    const labs = asList(
      await db.LabOrder.filter(
        {
          ...scope,
          status: { $in: ["ordered", "collected", "received", "in_progress", "resulted"] },
        },
        { limit: 120 },
      ),
    );
    const critical = labs.filter(
      (l) =>
        ["critical_low", "critical_high"].includes(l.result_flag) &&
        ["resulted", "validated", "released"].includes(l.status),
    );
    const drafts = asList(
      await db.ClinicalNote.filter(
        { tenant_id: staff.tenant_id, status: "draft" },
        { sort: "created_date", limit: 10 },
      ),
    );
    const prescriptions = asList(
      await db.DrugOrder.filter(
        { ...scope, status: { $in: ["active", "partially_dispensed", "prescribed"] } },
        { limit: 60 },
      ),
    );

    const ids = [
      ...open.map((e) => e.patient_id),
      ...critical.map((l) => l.patient_id),
      ...drafts.map((n) => n.patient_id),
    ];
    const unique = [...new Set(ids.filter(Boolean))];
    const patients = unique.length
      ? asList(
          await db.Patient.filter(
            { tenant_id: staff.tenant_id, id: { $in: unique } },
            { limit: 200 },
          ),
        )
      : [];
    const byId = Object.fromEntries(patients.map((p) => [p.id, p]));

    const queue = open.map((e) => ({
      id: e.id,
      time: e.started_at,
      mrn: byId[e.patient_id]?.mrn || "",
      name: patientName(byId[e.patient_id]),
      age: ageFrom(byId[e.patient_id]?.birth_date),
      sex: byId[e.patient_id]?.sex || "",
      complaint: e.chief_complaint || "No complaint recorded",
      clinician: e.clinician_name || "",
      status: e.status,
      triage: e.triage || "routine",
      wait: waitLabel(e.started_at),
    }));

    const waiting = open.filter((e) => e.status === "waiting");
    const waits = waiting
      .map((e) => Math.round((Date.now() - new Date(e.started_at || e.created_date).getTime()) / 60000))
      .filter((n) => Number.isFinite(n) && n >= 0)
      .sort((a, b) => a - b);
    const median = waits.length ? waits[Math.floor(waits.length / 2)] : null;

    const counts = {
      waiting: waiting.length,
      inConsultation: open.filter((e) => e.status === "in_consultation").length,
      resultsPending: labs.filter((l) => l.status === "ordered").length,
      pharmacyQueue: prescriptions.length,
    };

    const attention = [
      ...critical.slice(0, 3).map((l) => ({
        id: l.id,
        kind: "critical",
        title: "Critical result",
        detail: `${l.test_name} ${l.result_value}${l.result_unit ? ` ${l.result_unit}` : ""} — ${patientName(byId[l.patient_id])}`,
        meta: `${l.resulted_by_name || "Laboratory"} · ${l.resulted_at ? new Date(l.resulted_at).toISOString().slice(11, 16) : ""}`,
      })),
      ...drafts.slice(0, 3).map((n) => ({
        id: n.id,
        kind: "unsigned",
        title: "Unsigned note",
        detail: `Consultation note — ${patientName(byId[n.patient_id])}`,
        meta: `${n.author_name || "Clinician"} · draft`,
      })),
    ];

    let activity = [];
    if (caps.audit) {
      const events = asList(
        await db.AuditEvent.filter(
          { tenant_id: staff.tenant_id },
          { sort: "-created_date", limit: 8 },
        ),
      );
      activity = events.map((ev) => ({
        id: ev.id,
        actor: ev.actor_name,
        action: String(ev.action).replace(/_/g, " "),
        subject: ev.detail || ev.resource_type,
        time: ev.created_date ? new Date(ev.created_date).toISOString().slice(11, 16) : "",
      }));
    }

    return {
      caps,
      header,
      queue,
      counts,
      medianWait: median === null ? "—" : `${median} min`,
      attention,
      activity,
    };
  });