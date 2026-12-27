import "server-only";
// Imaging: structured reporting with an append-only history, critical-finding
// escalation, time-limited viewer grants, audited image release, external
// teleradiology assignments, dose reporting and PACS reconciliation.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { assertLicensed } from "@/server/hospital/workforce";
import { MODALITIES, modalityLabel, templateByCode } from "@/lib/hospital/imagingReference";
import { patientName } from "@/lib/hospital/format";

const asArray = (res) => (Array.isArray(res) ? res : res?.items || []);

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export const saveReportDraft = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      templateCode: z.string().max(40).optional(),
      structured: z.record(z.string(), z.any()).optional(),
      findings: z.string().max(6000).optional(),
      impression: z.string().max(4000).optional(),
      recommendation: z.string().max(2000).optional(),
      keyImages: z.array(z.string().max(300)).max(20).optional(),
      preliminary: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "report.draft" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!REPORTABLE.includes(order.status) && order.status !== "in_progress") {
      throw new AccessError("Images must be acquired before a report is written.", "BAD_STATE", 400);
    }

    const template = templateByCode(data.templateCode || "generic");
    const existing = order.report_id
      ? await db.RadiologyReport.get(order.report_id).catch(() => null)
      : null;

    if (existing && FINAL_STATES.includes(existing.status)) {
      throw new AccessError(
        "This report is signed. Changes are recorded as an addendum, never by editing the original.",
        "SIGNED_IMMUTABLE",
        400,
      );
    }

    const payload = {
      tenant_id: staff.tenant_id,
      order_id: order.id,
      patient_id: order.patient_id,
      accession_number: order.accession_number || order.order_number,
      template_code: template.code,
      template_name: template.name,
      modality: order.modality,
      structured: data.structured || {},
      findings: data.findings || "",
      impression: data.impression || "",
      recommendation: data.recommendation || "",
      key_images: data.keyImages || [],
      status: data.preliminary ? "preliminary" : "draft",
      author_id: staff.user_id,
      author_name: staff.full_name,
      author_role: staff.staff_role,
      version: existing?.version || 1,
      version_of: existing?.version_of || existing?.id || "",
    };

    const saved = existing
      ? await db.RadiologyReport.update(existing.id, payload)
      : await db.RadiologyReport.create(payload);

    const orderPatch = { report_id: saved.id };
    if (order.status === "acquired" && data.preliminary) orderPatch.status = "preliminary";
    await db.ImagingOrder.update(order.id, orderPatch);

    await auditOrder(db, staff, order, {
      action: existing ? "update" : "create",
      purpose: "report drafting",
      detail: `${data.preliminary ? "Preliminary" : "Draft"} ${template.name} report ${
        existing ? "updated" : "started"
      } for accession ${payload.accession_number}`,
    });
    return saved;
  });

export const signReport = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      reportId: z.string().min(1),
      critical: z.boolean().optional(),
      criticalCategory: z.string().max(120).optional(),
      criticalDescription: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "report.sign" });
    await assertLicensed(db, staff, "signing a radiology report");
    const licence = licenceState(staff);
    if (!licence.ok) {
      throw new AccessError(
        `A valid professional licence is required to sign a report. ${licence.message}`,
        "LICENCE_INVALID",
      );
    }
    if (staff.staff_role === "radiology_resident") {
      throw new AccessError(
        "A resident may record a preliminary report; a consultant radiologist signs it.",
        "ROLE_DENIED",
      );
    }

    const report = await db.RadiologyReport.get(data.reportId).catch(() => null);
    if (!report) throw notFound("Report");
    if (report.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "RadiologyReport", report.id);
    }
    const order = await loadOrder(db, staff, report.order_id);

    if (FINAL_STATES.includes(report.status)) {
      throw new AccessError("This report is already signed.", "BAD_STATE", 400);
    }
    if (!report.impression || report.impression.trim().length < 3) {
      throw new AccessError("An impression is required before signing.", "INCOMPLETE", 400);
    }
    if (data.critical && !data.criticalCategory) {
      throw new AccessError("Choose the critical-finding category.", "INCOMPLETE", 400);
    }

    const setting = await settingOf(db, staff.tenant_id);
    const signed = await db.RadiologyReport.update(report.id, {
      status: "final",
      signed_by_id: staff.user_id,
      signed_by_name: staff.full_name,
      signed_at: nowIso(),
      critical: !!data.critical,
      critical_category: data.criticalCategory || "",
    });

    await db.ImagingOrder.update(order.id, { status: "final", report_id: signed.id });

    await auditOrder(db, staff, order, {
      action: "sign",
      purpose: "report signing",
      detail: `${report.template_name} report signed${
        data.critical ? ` — CRITICAL: ${data.criticalCategory}` : ""
      }`,
    });

    let finding = null;
    if (data.critical) {
      const dueMinutes = Number(setting.critical_escalation_minutes) || 30;
      finding = await db.CriticalFinding.create({
        tenant_id: staff.tenant_id,
        order_id: order.id,
        report_id: signed.id,
        patient_id: order.patient_id,
        category: data.criticalCategory,
        description:
          data.criticalDescription ||
          `${data.criticalCategory} reported on ${order.procedure_name}`,
        severity: "critical",
        notified_to_id: order.requested_by_id,
        notified_to_name: order.requested_by_name,
        notified_by_id: staff.user_id,
        notified_by_name: staff.full_name,
        notified_at: nowIso(),
        acknowledge_due_at: new Date(Date.now() + dueMinutes * 60_000).toISOString(),
        status: "open",
        escalation_level: 0,
      });

      await notify(db, staff, {
        staffId: order.requested_by_id,
        patientId: order.patient_id,
        kind: "critical_finding",
        title: `Critical finding: ${data.criticalCategory}`,
        body: `${order.procedure_name} — acknowledge within ${dueMinutes} minutes. Open the study to see the report.`,
        resourceId: order.id,
        linkTo: `/imaging/studies/${order.id}`,
        severity: "critical",
      });

      await auditOrder(db, staff, order, {
        action: "escalate",
        purpose: "critical finding",
        detail: `Critical finding raised (${data.criticalCategory}); ${order.requested_by_name} must acknowledge within ${dueMinutes} minutes`,
      });
    }

    return { report: signed, finding };
  });

export const releaseReport = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ reportId: z.string().min(1), wholeNormal: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "report.release" });
    const report = await db.RadiologyReport.get(data.reportId).catch(() => null);
    if (!report) throw notFound("Report");
    if (report.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "RadiologyReport", report.id);
    }
    const order = await loadOrder(db, staff, report.order_id);

    if (report.status !== "final") {
      throw new AccessError("Only a signed report can be released.", "BAD_STATE", 400);
    }

    const released = await db.RadiologyReport.update(report.id, {
      released_by_id: staff.user_id,
      released_by_name: staff.full_name,
      released_at: nowIso(),
    });

    const updated = await db.ImagingOrder.update(order.id, {
      status: "released",
      released_at: nowIso(),
      requester_notified_at: nowIso(),
    });

    // Never the content: a notice that says a report is ready, and nothing more.
    await notify(db, staff, {
      staffId: order.requested_by_id,
      patientId: order.patient_id,
      kind: "report_ready",
      title: "Imaging report available",
      body: `${order.procedure_name}: the report is signed and released. Log in to view it.`,
      resourceId: order.id,
      linkTo: `/imaging/studies/${order.id}`,
      severity: "info",
    });

    await auditOrder(db, staff, order, {
      action: "result_release",
      purpose: "report release",
      detail: `Report released to ${order.requested_by_name} (notice only, no clinical content sent)`,
    });
    const { flowChanged } = await import("@/server/hospital/imagingDependencies");
    await flowChanged(db, staff.tenant_id, order.patient_id);
    const { resultFiled } = await import("@/server/portal/release");
    await resultFiled(db, "imaging", updated, { confirmed: data.wholeNormal });
    return { report: released, order: updated };
  });

export const addReportAddendum = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      reportId: z.string().min(1),
      body: z.string().min(3).max(4000),
      reason: z.string().min(3).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "report.sign" });
    const report = await db.RadiologyReport.get(data.reportId).catch(() => null);
    if (!report) throw notFound("Report");
    if (report.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "RadiologyReport", report.id);
    }
    const order = await loadOrder(db, staff, report.order_id);

    if (!FINAL_STATES.includes(report.status)) {
      throw new AccessError("Only a signed report takes an addendum.", "BAD_STATE", 400);
    }

    const addendum = await db.ReportAddendum.create({
      tenant_id: staff.tenant_id,
      report_id: report.id,
      order_id: order.id,
      patient_id: order.patient_id,
      version: Number(report.version || 1) + 1,
      body: data.body,
      reason: data.reason,
      author_id: staff.user_id,
      author_name: staff.full_name,
      created_at: nowIso(),
      requester_notified_at: nowIso(),
    });

    // The original stays exactly as signed; the addendum is appended to it.
    const updated = await db.RadiologyReport.update(report.id, {
      version: Number(report.version || 1) + 1,
      addendum_count: Number(report.addendum_count || 0) + 1,
    });

    await notify(db, staff, {
      staffId: order.requested_by_id,
      patientId: order.patient_id,
      kind: "report_ready",
      title: "Imaging report addendum",
      body: `${order.procedure_name}: an addendum was added to the report. Log in to view it.`,
      resourceId: order.id,
      linkTo: `/imaging/studies/${order.id}`,
      severity: "warning",
    });

    await auditOrder(db, staff, order, {
      action: "amend",
      purpose: "report addendum",
      detail: `Addendum added to report v${report.version}: ${data.reason}`,
    });
    if (order.status === "released") {
      const { resultFiled } = await import("@/server/portal/release");
      await resultFiled(db, "imaging", order, { corrected: true });
    }
    return { report: updated, addendum };
  });

export const markReportEnteredInError = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ reportId: z.string().min(1), reason: z.string().min(5).max(300) }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "report.error" });
    const report = await db.RadiologyReport.get(data.reportId).catch(() => null);
    if (!report) throw notFound("Report");
    if (report.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "RadiologyReport", report.id);
    }
    const order = await loadOrder(db, staff, report.order_id);

    const updated = await db.RadiologyReport.update(report.id, {
      status: "entered_in_error",
      entered_in_error_reason: data.reason,
      entered_in_error_by_name: staff.full_name,
      entered_in_error_at: nowIso(),
    });

    await auditOrder(db, staff, order, {
      action: "amend",
      purpose: "report entered in error",
      detail: `Report marked entered in error. Reason: ${data.reason}. The report is retained, never deleted.`,
    });
    const { withdrawRelease } = await import("@/server/portal/release");
    await withdrawRelease(db, order);
    return updated;
  });

// ---------------------------------------------------------------------------
// Critical findings
// ---------------------------------------------------------------------------

// Time-based escalation, run whenever the list is read. In production a
// scheduled job calls the same rule every few minutes.
async function sweepCritical(db, tenantId) {
  const { nowIso } = await import("@/server/hospital/imagingDependencies");
  const rows = asArray(
    await db.CriticalFinding.filter(
      { tenant_id: tenantId, status: "open" },
      { limit: 100 },
    ),
  );
  const now = Date.now();
  for (const row of rows) {
    if (row.acknowledge_due_at && new Date(row.acknowledge_due_at).getTime() < now) {
      await db.CriticalFinding.update(row.id, {
        status: "escalated",
        escalated_at: nowIso(),
        escalation_level: Number(row.escalation_level || 0) + 1,
        escalated_to: "Radiology manager and clinical lead",
      });
      await db.AuditEvent.create({
        tenant_id: tenantId,
        actor_name: "Imaging escalation",
        actor_role: "system",
        action: "escalate",
        resource_type: "CriticalFinding",
        resource_id: row.id,
        patient_id: row.patient_id,
        detail: `Critical finding not acknowledged by ${row.acknowledge_due_at}; escalated to radiology manager and clinical lead`,
      });
    }
  }
}

export const listCriticalFindings = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    await sweepCritical(db, staff.tenant_id);

    const rows = asArray(
      await db.CriticalFinding.filter(
        { tenant_id: staff.tenant_id, status: { $in: ["open", "escalated", "acknowledged"] } },
        { sort: "-notified_at", limit: 60 },
      ),
    );
    const orders = rows.length
      ? asArray(
          await db.ImagingOrder.filter(
            { tenant_id: staff.tenant_id, id: { $in: [...new Set(rows.map((r) => r.order_id))] } },
            { limit: 60 },
          ),
        )
      : [];
    const patients = await patientsFor(db, staff.tenant_id, orders);
    const byOrder = new Map(orders.map((o) => [o.id, o]));

    const shaped = rows.map((r) => {
      const order = byOrder.get(r.order_id);
      return {
        ...r,
        procedure_name: order?.procedure_name || "",
        accession_number: order?.accession_number || "",
        patient_name: patientName(patients.get(r.patient_id)),
        mrn: patients.get(r.patient_id)?.mrn || "",
        mine: r.notified_to_id === staff.user_id,
      };
    });

    return {
      open: shaped.filter((r) => ["open", "escalated"].includes(r.status)),
      acknowledged: shaped.filter((r) => r.status === "acknowledged"),
    };
  });

export const acknowledgeCriticalFinding = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ findingId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "critical.notify" });
    const finding = await db.CriticalFinding.get(data.findingId).catch(() => null);
    if (!finding) throw notFound("Critical finding");
    if (finding.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "CriticalFinding", finding.id);
    }
    if (["acknowledged", "closed"].includes(finding.status)) return finding;

    const updated = await db.CriticalFinding.update(finding.id, {
      status: "acknowledged",
      acknowledged_by_id: staff.user_id,
      acknowledged_by_name: staff.full_name,
      acknowledged_at: nowIso(),
    });

    await writeAudit(db, staff, {
      action: "acknowledge",
      resourceType: "CriticalFinding",
      resourceId: finding.id,
      patientId: finding.patient_id,
      detail: `Critical finding acknowledged: ${finding.category}`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Viewer access
// ---------------------------------------------------------------------------

export const issueViewerGrant = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.view" });
    const order = await loadOrder(db, staff, data.orderId);
    const setting = await settingOf(db, staff.tenant_id);

    const study = asArray(
      await db.ImagingStudy.filter(
        { tenant_id: staff.tenant_id, order_id: order.id, reconciliation_status: "matched" },
        { limit: 1 },
      ),
    )[0];
    const uid = study?.study_instance_uid || order.study_uid || "";
    if (!uid) {
      throw new AccessError(
        "No images are stored for this study yet. Uploaded key images open from the study page.",
        "NO_IMAGES",
        400,
      );
    }

    const token = randomToken();
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const meta = requestMeta();
    await db.ViewerGrant.create({
      tenant_id: staff.tenant_id,
      order_id: order.id,
      study_uid: uid,
      patient_id: order.patient_id,
      token,
      purpose: "view",
      staff_id: staff.id,
      staff_name: staff.full_name,
      expires_at: expiresAt,
      ip_address: meta.ip,
    });

    await auditOrder(db, staff, order, {
      action: "read",
      purpose: "image viewing",
      detail: `Time-limited viewer grant issued for study ${uid} (expires ${expiresAt})`,
    });

    return {
      token,
      expires_at: expiresAt,
      viewer_url: setting.viewer_url || "",
      url: `/api/public-routes/imaging-viewer?token=${token}`,
      configured: !!setting.viewer_url,
    };
  });

// ---------------------------------------------------------------------------
// Image release
// ---------------------------------------------------------------------------

export const listReleaseRequests = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "image.release" });
    const rows = asArray(
      await db.ImageReleaseRequest.filter(
        { tenant_id: staff.tenant_id },
        { sort: "-requested_at", limit: 60 },
      ),
    );
    const orders = rows.length
      ? asArray(
          await db.ImagingOrder.filter(
            { tenant_id: staff.tenant_id, id: { $in: [...new Set(rows.map((r) => r.order_id))] } },
            { limit: 60 },
          ),
        )
      : [];
    const patients = await patientsFor(db, staff.tenant_id, orders);
    const byOrder = new Map(orders.map((o) => [o.id, o]));
    return {
      rows: rows.map((r) => {
        const order = byOrder.get(r.order_id);
        return {
          ...r,
          procedure_name: order?.procedure_name || "",
          accession_number: order?.accession_number || "",
          patient_name: patientName(patients.get(r.patient_id)),
          mrn: patients.get(r.patient_id)?.mrn || "",
        };
      }),
    };
  });

export const requestImageRelease = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      recipientType: z.enum(["patient", "external_provider"]),
      recipientName: z.string().min(2).max(120),
      recipientFacility: z.string().max(120).optional(),
      method: z.enum(["cd", "usb", "secure_link"]),
      identityChecked: z.boolean(),
      identityDocument: z.string().max(120).optional(),
      reason: z.string().min(3).max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "image.release" });
    const order = await loadOrder(db, staff, data.orderId);

    if (!data.identityChecked) {
      throw new AccessError(
        "Identity must be checked against a photo identification before images are released.",
        "IDENTITY_REQUIRED",
        400,
      );
    }

    const created = await db.ImageReleaseRequest.create({
      tenant_id: staff.tenant_id,
      order_id: order.id,
      patient_id: order.patient_id,
      recipient_type: data.recipientType,
      recipient_name: data.recipientName,
      recipient_facility: data.recipientFacility || "",
      method: data.method,
      identity_checked: true,
      identity_document: data.identityDocument || "",
      reason: data.reason,
      status: "pending",
      requested_by_id: staff.user_id,
      requested_by_name: staff.full_name,
      requested_at: nowIso(),
    });

    await auditOrder(db, staff, order, {
      action: "export",
      purpose: "image release request",
      detail: `Release requested to ${data.recipientName} by ${data.method}; identity checked (${
        data.identityDocument || "document not recorded"
      })`,
    });
    return created;
  });

export const decideImageRelease = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      requestId: z.string().min(1),
      decision: z.enum(["approved", "declined"]),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "image.release" });
    const request = await db.ImageReleaseRequest.get(data.requestId).catch(() => null);
    if (!request) throw notFound("Release request");
    if (request.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "ImageReleaseRequest", request.id);
    }
    const order = await loadOrder(db, staff, request.order_id);

    const approved = data.decision === "approved";
    const patch = {
      status: approved ? "issued" : "declined",
      decided_by_id: staff.user_id,
      decided_by_name: staff.full_name,
      decided_at: nowIso(),
      decision_note: data.note || "",
      issued_at: approved ? nowIso() : "",
    };

    // A secure link is a time-limited viewer grant, not a permanent URL.
    let link = "";
    if (approved && request.method === "secure_link") {
      const study = asArray(
        await db.ImagingStudy.filter(
          { tenant_id: staff.tenant_id, order_id: order.id, reconciliation_status: "matched" },
          { limit: 1 },
        ),
      )[0];
      const token = randomToken();
      const expiresAt = new Date(Date.now() + 72 * 3600_000).toISOString();
      await db.ViewerGrant.create({
        tenant_id: staff.tenant_id,
        order_id: order.id,
        study_uid: study?.study_instance_uid || order.study_uid || "",
        patient_id: order.patient_id,
        token,
        purpose: "release",
        staff_id: staff.id,
        staff_name: staff.full_name,
        expires_at: expiresAt,
      });
      patch.link_expires_at = expiresAt;
      link = `/api/public-routes/imaging-viewer?token=${token}`;
    }

    const updated = await db.ImageReleaseRequest.update(request.id, patch);

    await auditOrder(db, staff, order, {
      action: approved ? "export" : "access_denied",
      purpose: "image release",
      detail: `Release to ${request.recipient_name} ${approved ? "issued" : "declined"}${
        data.note ? ` — ${data.note}` : ""
      }${link ? " (time-limited secure link)" : ""}`,
    });

    return { request: updated, link };
  });

// ---------------------------------------------------------------------------
// Teleradiology assignments
// ---------------------------------------------------------------------------

export const listTeleradiology = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    const setting = await settingOf(db, staff.tenant_id);
    const rows = asArray(
      await db.TeleradiologyAssignment.filter(
        { tenant_id: staff.tenant_id },
        { sort: "-assigned_at", limit: 40 },
      ),
    );
    const profiles = asArray(
      await db.StaffProfile.filter(
        { tenant_id: staff.tenant_id, status: "active" },
        { limit: 200 },
      ),
    ).filter((p) => p.staff_role === "teleradiologist");

    return {
      setting,
      rows: rows.map((r) => ({
        ...r,
        live: r.status === "active" && new Date(r.window_end).getTime() > Date.now(),
      })),
      radiologists: profiles.map((p) => ({ id: p.id, name: p.full_name, email: p.user_email })),
      canAssign: (staff.__actor?.permissions || new Set()).has("teleradiology.assign"),
      modalities: MODALITIES.map((key) => ({ key, label: modalityLabel(key) })),
    };
  });

export const assignTeleradiologist = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      staffProfileId: z.string().min(1),
      modalities: z.array(z.enum(MODALITIES)).max(6).optional(),
      orderIds: z.array(z.string().max(60)).max(50).optional(),
      windowStart: z.string().min(10),
      windowEnd: z.string().min(10),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "teleradiology.assign" });
    const setting = await settingOf(db, staff.tenant_id);
    if (!setting.teleradiology_enabled) {
      throw new AccessError(
        "External teleradiology is switched off for this facility. Enable it in imaging settings first.",
        "DISABLED",
        400,
      );
    }

    const profile = await db.StaffProfile.get(data.staffProfileId).catch(() => null);
    if (!profile || profile.tenant_id !== staff.tenant_id) throw notFound("Radiologist");
    if (profile.staff_role !== "teleradiologist") {
      throw new AccessError(
        "Only a staff profile with the external teleradiologist role can be assigned.",
        "BAD_ROLE",
        400,
      );
    }

    const start = new Date(data.windowStart);
    const end = new Date(data.windowEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new AccessError("The assignment window is not valid.", "BAD_DATE", 400);
    }

    const created = await db.TeleradiologyAssignment.create({
      tenant_id: staff.tenant_id,
      radiologist_staff_id: profile.id,
      radiologist_user_id: profile.user_id || "",
      radiologist_name: profile.full_name,
      modalities: data.modalities || [],
      order_ids: data.orderIds || [],
      window_start: start.toISOString(),
      window_end: end.toISOString(),
      status: "active",
      demographics_minimised: true,
      assigned_by_id: staff.user_id,
      assigned_by_name: staff.full_name,
      assigned_at: nowIso(),
      note: data.note || "",
    });

    await writeAudit(db, staff, {
      action: "assign_role",
      resourceType: "TeleradiologyAssignment",
      resourceId: created.id,
      detail: `External teleradiologist ${profile.full_name} assigned ${start.toISOString()} – ${end.toISOString()}${
        (data.modalities || []).length ? ` for ${data.modalities.join(", ")}` : ""
      }`,
    });
    return created;
  });

export const revokeTeleradiology = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ assignmentId: z.string().min(1), reason: z.string().max(200).optional() }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "teleradiology.assign" });
    const assignment = await db.TeleradiologyAssignment.get(data.assignmentId).catch(
      () => null,
    );
    if (!assignment) throw notFound("Assignment");
    if (assignment.tenant_id !== staff.tenant_id) {
      await denyForeign(db, staff, "TeleradiologyAssignment", assignment.id);
    }
    const updated = await db.TeleradiologyAssignment.update(assignment.id, {
      status: "revoked",
      revoked_at: nowIso(),
    });
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "TeleradiologyAssignment",
      resourceId: assignment.id,
      detail: `Access revoked for ${assignment.radiologist_name}${
        data.reason ? `: ${data.reason}` : ""
      }`,
    });
    return updated;
  });

// ---------------------------------------------------------------------------
// Dose and reconciliation
// ---------------------------------------------------------------------------

export const getDoseReport = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ month: z.string().max(7).optional() }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    const month = data.month || new Date().toISOString().slice(0, 7);

    const rows = asArray(
      await db.DoseRecord.filter({ tenant_id: staff.tenant_id }, { limit: 500 }),
    ).filter((r) => (r.recorded_at || "").startsWith(month));

    const groups = new Map();
    for (const row of rows) {
      const key = `${row.modality}|${row.protocol || "unspecified"}`;
      const current = groups.get(key) || {
        modality: row.modality,
        protocol: row.protocol || "unspecified",
        studies: 0,
        dlp: 0,
        ctdivol: 0,
        dap: 0,
        fluoro: 0,
        effective: 0,
      };
      current.studies += 1;
      current.dlp += Number(row.dlp_mgycm) || 0;
      current.ctdivol += Number(row.ctdivol_mgy) || 0;
      current.dap += Number(row.dap_gycm2) || 0;
      current.fluoro += Number(row.fluoro_seconds) || 0;
      current.effective += Number(row.effective_dose_msv) || 0;
      groups.set(key, current);
    }

    return {
      month,
      total: rows.length,
      rows: [...groups.values()].map((g) => ({
        ...g,
        avg_dlp: g.studies ? Math.round(g.dlp / g.studies) : 0,
        avg_ctdivol: g.studies ? Math.round((g.ctdivol / g.studies) * 10) / 10 : 0,
        avg_effective: g.studies ? Math.round((g.effective / g.studies) * 100) / 100 : 0,
      })),
    };
  });

export const listReconciliation = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    const studies = asArray(
      await db.ImagingStudy.filter(
        { tenant_id: staff.tenant_id, reconciliation_status: "unmatched" },
        { sort: "-received_at", limit: 60 },
      ),
    );
    const candidates = asArray(
      await db.ImagingOrder.filter(
        { tenant_id: staff.tenant_id, status: { $in: ["arrived", "in_progress", "scheduled"] } },
        { sort: "-requested_at", limit: 100 },
      ),
    );
    const patients = await patientsFor(db, staff.tenant_id, candidates);
    return { studies, candidates: candidates.map((o) => decorate(o, patients)) };
  });

export const reconcileStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ studyId: z.string().min(1), orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.catalog" });
    const study = await db.ImagingStudy.get(data.studyId).catch(() => null);
    if (!study) throw notFound("Study");
    if (study.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ImagingStudy", study.id);
    const order = await loadOrder(db, staff, data.orderId);

    const updated = await db.ImagingStudy.update(study.id, {
      order_id: order.id,
      patient_id: order.patient_id,
      branch_id: order.branch_id || "",
      matched: true,
      reconciliation_status: "reconciled",
      reconciled_by_name: staff.full_name,
      reconciled_at: nowIso(),
    });

    await db.ImagingOrder.update(order.id, {
      study_uid: study.study_instance_uid || order.study_uid || "",
      image_count: Number(study.instance_count) || order.image_count || 0,
      status: ["arrived", "in_progress", "scheduled"].includes(order.status)
        ? "acquired"
        : order.status,
    });

    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "PACS reconciliation",
      detail: `Study ${study.study_instance_uid || study.id} (accession ${
        study.accession_number || "none"
      }) reconciled to accession ${order.accession_number || order.order_number} by hand`,
    });
    return updated;
  });

export const discardUnmatchedStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ studyId: z.string().min(1), reason: z.string().min(5).max(300) }))
  .handler(async ({ data, context }) => {
    const { AccessError, authorize, denyForeign, notFound, requestMeta, writeAudit, licenceState, FINAL_STATES, REPORTABLE, auditOrder, decorate, loadOrder, notify, nowIso, patientsFor, randomToken, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.catalog" });
    const study = await db.ImagingStudy.get(data.studyId).catch(() => null);
    if (!study) throw notFound("Study");
    if (study.tenant_id !== staff.tenant_id) await denyForeign(db, staff, "ImagingStudy", study.id);

    const updated = await db.ImagingStudy.update(study.id, {
      reconciliation_status: "discarded",
      reconciled_by_name: staff.full_name,
      reconciled_at: nowIso(),
    });
    await writeAudit(db, staff, {
      action: "update",
      resourceType: "ImagingStudy",
      resourceId: study.id,
      detail: `Unmatched study discarded from the reconciliation queue: ${data.reason}`,
    });
    return updated;
  });