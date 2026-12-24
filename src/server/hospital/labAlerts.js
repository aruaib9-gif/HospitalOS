import "server-only";
// Critical-result alerts. A released critical value raises an alert addressed to
// the ordering clinician. Nothing here sends the value by SMS or WhatsApp: the
// notice says a result is ready and the clinician opens the record.
//
// Escalation is evaluated when the list is opened (there is no scheduler in the
// prototype): an unacknowledged alert past its window is escalated to the
// clinic lead and the escalation is audited.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import {
  AccessError,
  asList,
  authorize,
  denyForeign,
  writeAudit,
} from "@/server/hospital/access";
import { patientName } from "@/lib/hospital/format";

const OPEN = ["open", "escalated"];

export const listCriticalAlerts = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "lab" });

    const scope = { tenant_id: staff.tenant_id };
    if (staff.branchIds) scope.branch_id = { $in: staff.branchIds };

    const alerts = await db.CriticalAlert.filter(
      { ...scope, status: { $in: OPEN } },
      { sort: "-notified_at", limit: 60 },
    );

    const rows = asList(alerts);
    const now = Date.now();
    const escalated = [];

    for (const alert of rows) {
      const dueAt =
        new Date(alert.notified_at).getTime() +
        (Number(alert.escalate_after_minutes) || 30) * 60_000;
      if (alert.escalated_at || now < dueAt) continue;

      const encounter = alert.order_id
        ? await db.LabOrder.get(alert.order_id).catch(() => null)
        : null;
      const department = encounter?.section ? `${encounter.section} lead` : "clinic lead";

      const updated = await db.CriticalAlert.update(alert.id, {
        status: "escalated",
        escalated_to_name: department,
        escalated_at: new Date().toISOString(),
      });
      escalated.push(updated);
      await writeAudit(db, staff, {
        action: "escalate",
        resourceType: "CriticalAlert",
        resourceId: alert.id,
        patientId: alert.patient_id,
        patientMrn: alert.patient_mrn || "",
        purpose: "critical result escalation",
        detail: `${alert.test_name} critical result was not acknowledged within ${
          alert.escalate_after_minutes || 30
        } minutes; escalated to the ${department}`,
      });
    }

    const merged = rows.map((row) => escalated.find((e) => e.id === row.id) || row);
    const patientIds = [...new Set(merged.map((a) => a.patient_id).filter(Boolean))];
    const patientRows = patientIds.length
      ? asList(
          await db.Patient.filter(
            { tenant_id: staff.tenant_id, id: { $in: patientIds } },
            { limit: 60 },
          ),
        )
      : [];

    return {
      alerts: merged.map((a) => {
        const patient = patientRows.find((p) => p.id === a.patient_id);
        return {
          ...a,
          patient_name: patientName(patient),
          mrn: patient?.mrn || a.patient_mrn || "",
          mine: a.notified_to_id === staff.user_id,
        };
      }),
      open_count: merged.length,
      mine_count: merged.filter((a) => a.notified_to_id === staff.user_id).length,
    };
  });

export const acknowledgeAlert = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ alertId: z.string().min(1), note: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "result.release" });

    const alert = await db.CriticalAlert.get(data.alertId).catch(() => null);
    if (!alert) throw new AccessError("Alert not found.", "NOT_FOUND", 404);
    if (alert.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "CriticalAlert", data.alertId);
    }
    if (!OPEN.includes(alert.status)) {
      throw new AccessError("This alert has already been closed.", "BAD_STATE", 400);
    }

    const updated = await db.CriticalAlert.update(alert.id, {
      status: "acknowledged",
      acknowledged_by_id: staff.user_id,
      acknowledged_by_name: staff.full_name,
      acknowledged_at: new Date().toISOString(),
      ack_note: data.note || "",
    });

    await writeAudit(db, staff, {
      action: "acknowledge",
      resourceType: "CriticalAlert",
      resourceId: alert.id,
      patientId: alert.patient_id,
      patientMrn: alert.patient_mrn || "",
      purpose: "critical result acknowledgement",
      detail: `${alert.test_name} critical result acknowledged${data.note ? `: ${data.note}` : ""}`,
    });

    return updated;
  });