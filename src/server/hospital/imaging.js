import "server-only";
// Imaging: catalogue, ordering with the charge created server-side, HMO
// pre-authorisation, protocol, scheduling, the safety gates that decide whether
// a study may start, accessioning, the modality worklist and the PACS match.
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { CRITICAL_CATEGORIES, MODALITIES, MODALITY_META, REPORT_TEMPLATES, modalityLabel } from "@/lib/hospital/imagingReference";

// Pure helpers only. The browser loads this module for its server functions, so
// anything used outside a handler must not come from a server-only module.
const asArray = (res) => (Array.isArray(res) ? res : res?.items || []);
const isoNow = () => new Date().toISOString();
// Moves the patient's visit on after an imaging change.
const updateFlow = async (db, staff, patientId) => {
  const { flowChanged } = await import("@/server/hospital/imagingDependencies");
  await flowChanged(db, staff.tenant_id, patientId);
};
const lagosDay = (iso) =>
  new Date(iso || Date.now()).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export const getImagingCatalogue = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    await ensureSeed(db, staff.tenant_id);

    const [procedures, rooms, setting] = await Promise.all([
      db.ImagingProcedure.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "sort_order", limit: 200 },
      ),
      db.ImagingRoom.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "modality", limit: 60 },
      ),
      settingOf(db, staff.tenant_id),
    ]);

    return {
      procedures: asArray(procedures),
      rooms: asArray(rooms),
      templates: REPORT_TEMPLATES,
      criticalCategories: CRITICAL_CATEGORIES,
      modalities: MODALITIES.map((key) => ({ key, label: MODALITY_META[key].label })),
      setting,
    };
  });

export const saveImagingProcedure = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      code: z.string().min(2).max(40),
      name: z.string().min(2).max(120),
      modality: z.enum(MODALITIES),
      bodyPart: z.string().max(60).optional(),
      contrast: z.boolean().optional(),
      ionising: z.boolean().optional(),
      requiresPregnancyCheck: z.boolean().optional(),
      prepInstructions: z.string().max(400).optional(),
      durationMinutes: z.number().min(5).max(240).optional(),
      priceKobo: z.number().min(0).optional(),
      reportTemplate: z.string().max(40).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.catalog" });

    const payload = {
      tenant_id: staff.tenant_id,
      code: data.code,
      code_system: "Local",
      name: data.name,
      modality: data.modality,
      body_part: data.bodyPart || "",
      contrast: !!data.contrast,
      ionising: data.ionising ?? MODALITY_META[data.modality].ionising,
      requires_pregnancy_check: !!data.requiresPregnancyCheck,
      prep_instructions: data.prepInstructions || "",
      duration_minutes: data.durationMinutes || 15,
      price_kobo: Math.round(data.priceKobo || 0),
      report_template: data.reportTemplate || "generic",
      is_active: data.isActive !== false,
    };

    const saved = data.id
      ? await db.ImagingProcedure.update(data.id, payload)
      : await db.ImagingProcedure.create(payload);

    await writeAudit(db, staff, {
      action: data.id ? "update" : "create",
      resourceType: "ImagingProcedure",
      resourceId: saved.id,
      detail: `${saved.name} (${saved.modality}) saved in the imaging catalogue`,
    });
    return saved;
  });

export const saveImagingRoom = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(2).max(80),
      modality: z.enum(MODALITIES),
      branchId: z.string().optional(),
      aeTitle: z.string().max(16).optional(),
      location: z.string().max(80).optional(),
      pacsMode: z.enum(["orthanc", "dicomweb", "external_pacs", "none"]).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.catalog" });

    const payload = {
      tenant_id: staff.tenant_id,
      name: data.name,
      modality: data.modality,
      branch_id: data.branchId || "",
      ae_title: (data.aeTitle || data.modality.toUpperCase()).slice(0, 16),
      location: data.location || "",
      pacs_mode: data.pacsMode || "none",
      is_active: data.isActive !== false,
    };

    const saved = data.id
      ? await db.ImagingRoom.update(data.id, payload)
      : await db.ImagingRoom.create({
          ...payload,
          integration_key: crypto.randomUUID().replace(/-/g, ""),
        });

    await writeAudit(db, staff, {
      action: data.id ? "update" : "branch_create",
      resourceType: "ImagingRoom",
      resourceId: saved.id,
      detail: `Imaging room ${saved.name} (${saved.modality}) saved`,
    });
    return saved;
  });

export const updateImagingSetting = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      pregnancyAgeMin: z.number().min(0).max(60).optional(),
      pregnancyAgeMax: z.number().min(0).max(80).optional(),
      contrastEgfrThreshold: z.number().min(1).max(120).optional(),
      contrastCreatinineMaxDays: z.number().min(1).max(365).optional(),
      criticalEscalationMinutes: z.number().min(5).max(240).optional(),
      preauthModalities: z.array(z.enum(MODALITIES)).max(6).optional(),
      radiologistProtocol: z.boolean().optional(),
      defaultTatHours: z.number().min(1).max(168).optional(),
      viewerUrl: z.string().max(300).optional(),
      pacsWebBase: z.string().max(300).optional(),
      teleradiologyEnabled: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.catalog" });
    const current = await settingOf(db, staff.tenant_id);

    const patch = {
      pregnancy_age_min: data.pregnancyAgeMin ?? current.pregnancy_age_min,
      pregnancy_age_max: data.pregnancyAgeMax ?? current.pregnancy_age_max,
      contrast_egfr_threshold: data.contrastEgfrThreshold ?? current.contrast_egfr_threshold,
      contrast_creatinine_max_days:
        data.contrastCreatinineMaxDays ?? current.contrast_creatinine_max_days,
      critical_escalation_minutes:
        data.criticalEscalationMinutes ?? current.critical_escalation_minutes,
      preauth_modalities: data.preauthModalities ?? current.preauth_modalities,
      radiologist_protocol: data.radiologistProtocol ?? current.radiologist_protocol,
      default_tat_hours: data.defaultTatHours ?? current.default_tat_hours,
      viewer_url: data.viewerUrl ?? current.viewer_url ?? "",
      pacs_web_base: data.pacsWebBase ?? current.pacs_web_base ?? "",
      teleradiology_enabled: data.teleradiologyEnabled ?? current.teleradiology_enabled,
      updated_by_id: staff.user_id,
      updated_by_name: staff.full_name,
      updated_at: isoNow(),
    };

    const saved = await db.ImagingSetting.update(current.id, patch);
    await writeAudit(db, staff, {
      action: "settings_update",
      resourceType: "ImagingSetting",
      resourceId: saved.id,
      detail: "Imaging policy updated",
    });
    return saved;
  });

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

export const requestImaging = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      encounterId: z.string().min(1),
      items: z
        .array(
          z.object({
            code: z.string().min(1).max(40),
            laterality: z.enum(["none", "left", "right", "bilateral"]).optional(),
          }),
        )
        .min(1)
        .max(8),
      clinicalIndication: z.string().min(3).max(400),
      urgency: z.enum(["routine", "urgent", "stat"]).optional(),
      pregnancyStatus: z
        .enum(["not_applicable", "not_pregnant", "possibly_pregnant", "pregnant"])
        .optional(),
      contrastNote: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.request" });

    if (!CLINICAL_ROLES.includes(staff.staff_role)) {
      throw new AccessError("Only clinicians can request imaging.", "ROLE_DENIED");
    }
    const licence = licenceState(staff);
    if (!licence.ok) {
      throw new AccessError(
        `A valid professional licence is required to request imaging. ${licence.message}`,
        "LICENCE_INVALID",
      );
    }

    const { encounter, patient } = await loadEncounter(db, staff, data.encounterId);
    if (encounter.signed_at) {
      throw new AccessError(
        "This encounter is signed; new requests need a new visit.",
        "SIGNED_IMMUTABLE",
      );
    }

    await ensureSeed(db, staff.tenant_id);
    const setting = await settingOf(db, staff.tenant_id);

    const codes = [...new Set(data.items.map((i) => i.code))];
    const defs = asArray(
      await db.ImagingProcedure.filter(
        { tenant_id: staff.tenant_id, code: { $in: codes }, is_active: true },
        { limit: 20 },
      ),
    );
    if (defs.length !== codes.length) {
      throw new AccessError("One of those procedures is not in the catalogue.", "BAD_CODE", 400);
    }

    // Pregnancy: mandatory for a woman of child-bearing age when the procedure
    // asks for it. "Possibly pregnant" holds the study for a radiologist.
    const needsPregnancy = defs.some((d) => pregnancyAppliesForBand(d, patient, setting));
    if (needsPregnancy && (!data.pregnancyStatus || data.pregnancyStatus === "not_applicable")) {
      throw new AccessError(
        "Pregnancy status is required for this patient and this procedure. Answer it before ordering.",
        "PREGNANCY_REQUIRED",
        400,
      );
    }

    const allergies = asArray(
      await db.Allergy.filter(
        { tenant_id: staff.tenant_id, patient_id: patient.id, nka: false },
        { limit: 20 },
      ),
    );
    const contrastAllergy = allergies.some((a) =>
      /iodin|contrast|gadolin/i.test(`${a.substance || ""} ${a.reaction || ""}`),
    );

    const urgency = data.urgency || "routine";
    const payerType = patient.payer_type || "self_pay";
    const isHmo = ["hmo", "corporate", "nhia"].includes(payerType);
    const now = new Date();

    const payloads = defs.map((def, index) => {
      const preauthRequired =
        isHmo &&
        (def.requires_preauth ||
          (setting.preauth_modalities || []).includes(def.modality) ||
          def.contrast);
      const heldPregnancy = ["possibly_pregnant", "pregnant"].includes(
        data.pregnancyStatus || "not_applicable",
      );
      const heldContrast = def.contrast && contrastAllergy;

      let status = "requested";
      const holds = [];
      if (preauthRequired && urgency !== "stat") status = "awaiting_preauth";
      if (heldPregnancy) {
        status = "awaiting_approval";
        holds.push("pregnancy");
      }
      if (heldContrast) {
        status = "awaiting_approval";
        holds.push("contrast_allergy");
      }
      if (setting.radiologist_protocol && status === "requested") status = "protocolled";

      return {
        tenant_id: staff.tenant_id,
        branch_id: encounter.branch_id || "",
        patient_id: patient.id,
        encounter_id: encounter.id,
        order_number: `IMG-${now.getTime().toString(36).toUpperCase()}-${index + 1}`,
        accession_number: "",
        procedure_code: def.code,
        procedure_name: def.name,
        modality: def.modality,
        body_part: def.body_part || "",
        laterality: data.items.find((i) => i.code === def.code)?.laterality || "none",
        contrast: !!def.contrast,
        ionising: !!def.ionising,
        clinical_indication: data.clinicalIndication,
        urgency,
        pregnancy_status: needsPregnancy ? data.pregnancyStatus : "not_applicable",
        status,
        hold_reason: holds.length
          ? holds.includes("pregnancy")
            ? "Pregnancy status needs a radiologist decision."
            : "Documented contrast allergy needs a radiologist decision and a premedication note."
          : "",
        preauth_required: preauthRequired,
        preauth_status: preauthRequired
          ? urgency === "stat"
            ? "retrospective"
            : "pending"
          : "not_required",
        preauth_note:
          urgency === "stat" && preauthRequired
            ? "STAT: proceeding, authorisation to follow retrospectively."
            : "",
        payer_type: payerType,
        hmo_name: patient.hmo_name || "",
        requested_by_id: staff.user_id,
        requested_by_name: staff.full_name,
        requested_at: now.toISOString(),
        tat_hours: Number(setting.default_tat_hours) || 24,
        tat_due_at: hoursFromNow(setting.default_tat_hours),
        payment_status: "not_required",
        image_count: 0,
      };
    });

    const orders = asArray(await db.ImagingOrder.bulkCreate(payloads));

    const charge = await postCharges(db, staff, {
      patient,
      encounter,
      source: { type: "procedure", label: orders.map((o) => o.order_number).join(", ") },
      lines: orders.map((order) => ({
        code: order.procedure_code,
        name: order.procedure_name,
        category: "radiology",
        quantity: 1,
        baseKobo: Number(defs.find((d) => d.code === order.procedure_code)?.price_kobo) || 0,
        sourceId: order.id,
      })),
      note: `Imaging: ${defs.map((d) => d.name).join(", ")}`,
    });

    if (charge.invoice) {
      for (const order of orders) {
        await db.ImagingOrder.update(order.id, {
          invoice_id: charge.invoice.id,
          payment_status: "unpaid",
        });
      }
    }

    for (const order of orders) {
      await auditOrder(db, staff, order, {
        action: "create",
        purpose: "investigation",
        detail: `${order.procedure_name} (${order.modality}) requested ${urgency}${
          order.status === "awaiting_approval" ? ` — held: ${order.hold_reason}` : ""
        }${order.preauth_required ? ` — pre-authorisation ${order.preauth_status}` : ""}${
          charge.invoice ? `, charged on ${charge.invoice.invoice_number}` : ""
        }`,
      });
    }

    await updateFlow(db, staff, patient.id);
    return {
      orders,
      invoice_id: charge.invoice?.id || "",
      held: orders.some((o) => o.status === "awaiting_approval"),
    };
  });

export const cancelImagingOrder = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), reason: z.string().min(5).max(200) }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.cancel" });
    const order = await loadOrder(db, staff, data.orderId);

    if (![...OPEN_QUEUE, "scheduled", "arrived"].includes(order.status)) {
      throw new AccessError(
        "Only a study that has not been performed can be cancelled. Use 'not performed' once the patient is on the table.",
        "BAD_STATE",
        400,
      );
    }

    const updated = await db.ImagingOrder.update(order.id, {
      status: "cancelled",
      cancelled_reason: data.reason,
      cancelled_at: isoNow(),
    });

    const reversal = await reverseChargesForSource(db, staff, {
      sourceType: "procedure",
      sourceIds: [order.id],
      reason: `Imaging request cancelled: ${data.reason}`,
    });

    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "order cancellation",
      detail: `${order.procedure_name} cancelled. Reason: ${data.reason}${
        reversal.reversed ? ` — ${reversal.reversed} charge reversed` : ""
      }`,
    });
    await updateFlow(db, staff, order.patient_id);
    return updated;
  });

export const markNotPerformed = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      reason: z.enum(["patient_unfit", "contraindication", "equipment_down", "patient_declined"]),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.perform" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!["arrived", "in_progress"].includes(order.status)) {
      throw new AccessError("Only an arrived study can be marked not performed.", "BAD_STATE", 400);
    }
    const label = {
      patient_unfit: "Patient unfit",
      contraindication: "Contraindication",
      equipment_down: "Equipment down",
      patient_declined: "Patient declined",
    }[data.reason];
    const updated = await db.ImagingOrder.update(order.id, {
      status: "not_performed",
      not_performed_reason: `${label}${data.note ? `: ${data.note}` : ""}`,
    });
    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "study not performed",
      detail: `${order.procedure_name} not performed — ${label}${data.note ? `: ${data.note}` : ""}`,
    });
    await updateFlow(db, staff, order.patient_id);
    return updated;
  });

// ---------------------------------------------------------------------------
// Pre-authorisation (HMO)
// ---------------------------------------------------------------------------

export const decidePreauth = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      decision: z.enum(["approved", "declined"]),
      reference: z.string().max(60).optional(),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "preauth.request" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!order.preauth_required) {
      throw new AccessError("This study does not need pre-authorisation.", "BAD_STATE", 400);
    }

    const approved = data.decision === "approved";
    const updated = await db.ImagingOrder.update(order.id, {
      preauth_status: approved ? "approved" : "declined",
      preauth_reference: data.reference || "",
      preauth_note: data.note || "",
      preauth_decided_by_name: staff.full_name,
      preauth_decided_at: isoNow(),
      status: approved && order.status === "awaiting_preauth" ? "requested" : order.status,
      hold_reason: approved
        ? order.status === "awaiting_approval"
          ? order.hold_reason
          : ""
        : "Pre-authorisation declined: the study cannot be scheduled as HMO-billed.",
    });

    await auditOrder(db, staff, order, {
      action: "approve",
      purpose: "pre-authorisation",
      detail: `Pre-authorisation ${data.decision}${
        data.reference ? ` (${data.reference})` : ""
      } for ${order.procedure_name}${data.note ? ` — ${data.note}` : ""}`,
    });

    if (!approved) {
      await notify(db, staff, {
        staffId: order.requested_by_id,
        patientId: order.patient_id,
        kind: "report_ready",
        title: "Imaging pre-authorisation declined",
        body: `${order.procedure_name}: the HMO declined pre-authorisation. Convert to self-pay or discuss with the family.`,
        resourceId: order.id,
        linkTo: `/imaging/studies/${order.id}`,
        severity: "warning",
      });
    }
    await updateFlow(db, staff, order.patient_id);
    return updated;
  });

// ---------------------------------------------------------------------------
// Protocol and scheduling
// ---------------------------------------------------------------------------

export const protocolStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1), note: z.string().min(3).max(400) }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.protocol" });
    const order = await loadOrder(db, staff, data.orderId);
    if (!OPEN_QUEUE.includes(order.status)) {
      throw new AccessError("This study has already moved past protocol.", "BAD_STATE", 400);
    }
    const updated = await db.ImagingOrder.update(order.id, {
      protocol_note: data.note,
      protocol_by_name: staff.full_name,
      protocol_at: isoNow(),
    });
    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "protocol",
      detail: `Protocol recorded for ${order.procedure_name}: ${data.note}`,
    });
    return updated;
  });

export const scheduleStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      roomId: z.string().min(1),
      scheduledAt: z.string().min(10),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.schedule" });
    const order = await loadOrder(db, staff, data.orderId);
    const setting = await settingOf(db, staff.tenant_id);

    if (!OPEN_QUEUE.includes(order.status)) {
      throw new AccessError("This study is not waiting to be scheduled.", "BAD_STATE", 400);
    }
    if (order.status === "awaiting_approval") {
      throw new AccessError(
        `Held: ${order.hold_reason} A radiologist must decide before it is scheduled.`,
        "HELD",
        400,
      );
    }
    if (order.status === "awaiting_preauth") {
      if (order.urgency === "stat") {
        await db.ImagingOrder.update(order.id, { preauth_status: "retrospective" });
      } else {
        throw new AccessError(
          "This study needs pre-authorisation before it can be scheduled as HMO-billed.",
          "PREAUTH_REQUIRED",
          400,
        );
      }
    }
    if (order.preauth_required && order.preauth_status === "declined") {
      throw new AccessError(
        "Pre-authorisation was declined. It cannot be scheduled as HMO-billed.",
        "PREAUTH_DECLINED",
        400,
      );
    }
    if (setting.radiologist_protocol && !order.protocol_at) {
      throw new AccessError(
        "This facility protocols studies: a radiologist must record the protocol first.",
        "PROTOCOL_REQUIRED",
        400,
      );
    }

    const room = await db.ImagingRoom.get(data.roomId).catch(() => null);
    if (!room || room.tenant_id !== staff.tenant_id) throw notFound("Imaging room");
    if (room.modality !== order.modality) {
      throw new AccessError(
        `${room.name} is an ${modalityLabel(room.modality)} room; this study is ${modalityLabel(
          order.modality,
        )}.`,
        "ROOM_MISMATCH",
        400,
      );
    }

    const when = new Date(data.scheduledAt);
    if (Number.isNaN(when.getTime())) {
      throw new AccessError("That appointment time is not a valid date.", "BAD_DATE", 400);
    }

    // A slot collision is a real safety issue: two patients, one room.
    const sameDay = asArray(
      await db.ImagingOrder.filter(
        { tenant_id: staff.tenant_id, room_id: room.id, status: { $in: WORKABLE } },
        { limit: 60 },
      ),
    );
    const clash = sameDay.find(
      (o) =>
        o.id !== order.id &&
        o.scheduled_at &&
        Math.abs(new Date(o.scheduled_at).getTime() - when.getTime()) < 10 * 60_000,
    );
    if (clash) {
      throw new AccessError(
        `That slot is taken by ${clash.procedure_name} (${clash.order_number}). Choose another time.`,
        "SLOT_TAKEN",
        400,
      );
    }

    const updated = await db.ImagingOrder.update(order.id, {
      status: "scheduled",
      room_id: room.id,
      room_name: room.name,
      scheduled_at: when.toISOString(),
    });

    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "scheduling",
      detail: `${order.procedure_name} scheduled in ${room.name} for ${when.toISOString()}`,
    });
    await updateFlow(db, staff, order.patient_id);
    return updated;
  });

// ---------------------------------------------------------------------------
// Arrival, safety checklist, accession, performance
// ---------------------------------------------------------------------------

export const markArrived = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.schedule" });
    const order = await loadOrder(db, staff, data.orderId);
    if (order.status !== "scheduled") {
      throw new AccessError("Only a scheduled study can be marked arrived.", "BAD_STATE", 400);
    }
    const updated = await db.ImagingOrder.update(order.id, {
      status: "arrived",
      arrived_at: isoNow(),
    });
    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "arrival",
      detail: `${order.procedure_name}: patient arrived`,
    });
    return updated;
  });

export const saveSafetyChecklist = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      twoIdentifierCheck: z.boolean(),
      identifierValue: z.string().max(60).optional(),
      pregnancyAnswer: z
        .enum(["not_asked", "not_pregnant", "possibly_pregnant", "pregnant"])
        .optional(),
      metalScreen: z.boolean().optional(),
      implantDetails: z.string().max(300).optional(),
      contrastAllergy: z.boolean().optional(),
      creatinineValue: z.number().min(0).max(3000).optional(),
      creatinineUnit: z.string().max(12).optional(),
      creatinineDate: z.string().max(20).optional(),
      egfrValue: z.number().min(0).max(300).optional(),
      consent: z.boolean().optional(),
      notes: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.checklist" });
    const order = await loadOrder(db, staff, data.orderId);
    const setting = await settingOf(db, staff.tenant_id);

    if (!["scheduled", "arrived", "in_progress"].includes(order.status)) {
      throw new AccessError(
        "The checklist is completed once the patient is here.",
        "BAD_STATE",
        400,
      );
    }

    const existing = order.checklist_id
      ? await db.ImagingSafetyChecklist.get(order.checklist_id).catch(() => null)
      : null;
    const decision = existing?.radiologist_decision || "none";

    const values = {
      twoIdentifierCheck: data.twoIdentifierCheck,
      metalScreen: !!data.metalScreen,
      consent: !!data.consent,
      contrastAllergy: !!data.contrastAllergy,
      creatinineDate: data.creatinineDate || "",
      creatinineValue: data.creatinineValue,
      egfrValue: data.egfrValue,
      premedicationNote: existing?.premedication_note || "",
    };
    const blocks = checklistBlocks({ order, setting, values, decision });

    const payload = {
      tenant_id: staff.tenant_id,
      order_id: order.id,
      patient_id: order.patient_id,
      two_identifier_check: data.twoIdentifierCheck,
      identifier_value: data.identifierValue || "",
      pregnancy_answer: data.pregnancyAnswer || "not_asked",
      metal_screen: !!data.metalScreen,
      implant_details: data.implantDetails || "",
      contrast_allergy: !!data.contrastAllergy,
      creatinine_value: data.creatinineValue ?? null,
      creatinine_unit: data.creatinineUnit || "mg/dL",
      creatinine_date: data.creatinineDate || "",
      egfr_value: data.egfrValue ?? null,
      consent: !!data.consent,
      notes: data.notes || "",
      passed: blocks.length === 0,
      blocking_reasons: blocks,
      completed_by_id: staff.user_id,
      completed_by_name: staff.full_name,
      completed_at: isoNow(),
    };

    const saved = existing
      ? await db.ImagingSafetyChecklist.update(existing.id, payload)
      : await db.ImagingSafetyChecklist.create(payload);

    // The accession number is issued only once the safety gate is clear, and it
    // is what the modality worklist and the PACS match on.
    let accession = order.accession_number;
    if (blocks.length === 0 && !accession) {
      accession = await issueAccession(db, staff.tenant_id, order.modality);
    }

    const updated = await db.ImagingOrder.update(order.id, {
      checklist_id: saved.id,
      accession_number: accession || "",
      status: blocks.length === 0 ? "arrived" : order.status,
    });

    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "safety checklist",
      detail: blocks.length
        ? `Checklist saved with ${blocks.length} outstanding requirement(s): ${blocks.join(" ")}`
        : `Checklist passed${accession ? `; accession ${accession} issued` : ""}`,
    });

    return { checklist: saved, order: updated, blocks };
  });

export const decideHeldStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      decision: z.enum(["approved", "declined"]),
      note: z.string().min(3).max(400),
      premedicationNote: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.approve" });
    const order = await loadOrder(db, staff, data.orderId);
    const setting = await settingOf(db, staff.tenant_id);

    let checklist = order.checklist_id
      ? await db.ImagingSafetyChecklist.get(order.checklist_id).catch(() => null)
      : null;

    const approved = data.decision === "approved";

    // Re-evaluate with the radiologist's decision applied, so a decision alone
    // never clears a checklist that is still missing its identifiers.
    const values = {
      twoIdentifierCheck: checklist ? !!checklist.two_identifier_check : false,
      metalScreen: checklist ? !!checklist.metal_screen : false,
      consent: checklist ? !!checklist.consent : false,
      contrastAllergy: checklist ? !!checklist.contrast_allergy : false,
      creatinineDate: checklist?.creatinine_date || "",
      egfrValue: checklist?.egfr_value,
      premedicationNote: data.premedicationNote || checklist?.premedication_note || "",
    };
    const blocks = checklist
      ? checklistBlocks({ order, setting, values, decision: data.decision })
      : ["The safety checklist has not been completed yet."];

    if (checklist) {
      checklist = await db.ImagingSafetyChecklist.update(checklist.id, {
        radiologist_decision: data.decision,
        radiologist_id: staff.user_id,
        radiologist_name: staff.full_name,
        radiologist_note: data.note,
        premedication_note: data.premedicationNote || checklist.premedication_note || "",
        decided_at: isoNow(),
        passed: blocks.length === 0,
        blocking_reasons: blocks,
      });
    }

    const updated = await db.ImagingOrder.update(order.id, {
      status: approved && blocks.length === 0 ? "arrived" : "awaiting_approval",
      hold_reason: approved
        ? blocks.length
          ? blocks.join(" ")
          : ""
        : `Declined by ${staff.full_name}: ${data.note}`,
    });

    await auditOrder(db, staff, order, {
      action: "approve",
      purpose: "held study decision",
      detail: `Radiologist ${data.decision} ${order.procedure_name}. ${data.note}${
        data.premedicationNote ? ` Premedication: ${data.premedicationNote}` : ""
      }`,
    });

    await updateFlow(db, staff, order.patient_id);
    return { order: updated, checklist, blocks };
  });

export const startStudy = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.perform" });
    const order = await loadOrder(db, staff, data.orderId);
    const setting = await settingOf(db, staff.tenant_id);

    const checklist = order.checklist_id
      ? await db.ImagingSafetyChecklist.get(order.checklist_id).catch(() => null)
      : null;
    if (!checklist) {
      throw new AccessError(
        "Complete the safety checklist before the study starts.",
        "CHECKLIST_REQUIRED",
        400,
      );
    }
    const blocks = checklistBlocks({
      order,
      setting,
      values: {
        twoIdentifierCheck: !!checklist.two_identifier_check,
        metalScreen: !!checklist.metal_screen,
        consent: !!checklist.consent,
        contrastAllergy: !!checklist.contrast_allergy,
        creatinineDate: checklist.creatinine_date || "",
        egfrValue: checklist.egfr_value,
        premedicationNote: checklist.premedication_note || "",
      },
      decision: checklist.radiologist_decision || "none",
    });
    if (blocks.length) {
      throw new AccessError(blocks.join(" "), "CHECKLIST_BLOCKED", 400);
    }

    const updated = await db.ImagingOrder.update(order.id, { status: "in_progress" });
    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "study started",
      detail: `${order.procedure_name} started on ${order.room_name || "the modality"} (accession ${
        order.accession_number || "not issued"
      })`,
    });
    return updated;
  });

export const attachStudyImages = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      orderId: z.string().min(1),
      files: z
        .array(
          z.object({
            fileUri: z.string().min(1).max(600),
            fileName: z.string().max(200).optional(),
            mime: z.string().max(100).optional(),
            sizeBytes: z.number().min(0).optional(),
          }),
        )
        .min(1)
        .max(20),
    }),
  )
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { action: "imaging.perform" });
    const order = await loadOrder(db, staff, data.orderId);

    const documents = await db.ClinicalDocument.bulkCreate(
      data.files.map((file) => ({
        tenant_id: staff.tenant_id,
        patient_id: order.patient_id,
        encounter_id: order.encounter_id || "",
        title: `Imaging: ${order.procedure_name} (${order.accession_number || order.order_number})`,
        doc_type: "result_scan",
        file_uri: file.fileUri,
        file_name: file.fileName || "image",
        mime: file.mime || "",
        size_bytes: file.sizeBytes || 0,
        note: `Accession ${order.accession_number || order.order_number} — non-DICOM key images`,
        uploaded_by_id: staff.user_id,
        uploaded_by_name: staff.full_name,
        uploaded_at: isoNow(),
      })),
    );

    const count = (Number(order.image_count) || 0) + data.files.length;
    const updated = await db.ImagingOrder.update(order.id, {
      image_count: count,
      status: ["in_progress", "arrived", "scheduled"].includes(order.status)
        ? "acquired"
        : order.status,
    });

    await auditOrder(db, staff, order, {
      action: "update",
      purpose: "images attached",
      detail: `${data.files.length} key image(s) attached to accession ${
        order.accession_number || order.order_number
      }`,
    });
    await updateFlow(db, staff, order.patient_id);
    return { order: updated, documents: asArray(documents) };
  });

// ---------------------------------------------------------------------------
// Worklists
// ---------------------------------------------------------------------------

export const getImagingBoard = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    await ensureSeed(db, staff.tenant_id);
    const setting = await settingOf(db, staff.tenant_id);

    const scope = { tenant_id: staff.tenant_id, ...branchScope(staff) };
    const [queue, workable, rooms, notices] = await Promise.all([
      db.ImagingOrder.filter(
        { ...scope, status: { $in: OPEN_QUEUE } },
        { sort: "requested_at", limit: 120 },
      ),
      db.ImagingOrder.filter(
        { ...scope, status: { $in: WORKABLE } },
        { sort: "scheduled_at", limit: 120 },
      ),
      db.ImagingRoom.filter(
        { tenant_id: staff.tenant_id, is_active: true },
        { sort: "modality", limit: 40 },
      ),
      db.ClinicalNotice.filter(
        { tenant_id: staff.tenant_id, staff_id: staff.user_id },
        { sort: "-created_date", limit: 8 },
      ),
    ]);

    const queueRows = asArray(queue);
    const todayRows = asArray(workable).filter((o) => lagosDay(o.scheduled_at) === lagosDay());
    const patients = await patientsFor(db, staff.tenant_id, [...queueRows, ...todayRows]);

    return {
      queue: queueRows.map((o) => decorate(o, patients)),
      today: todayRows.map((o) => decorate(o, patients)),
      rooms: asArray(rooms).map((r) => ({ id: r.id, name: r.name, modality: r.modality })),
      setting,
      notices: asArray(notices),
      counts: {
        awaitingPreauth: queueRows.filter((o) => o.status === "awaiting_preauth").length,
        held: queueRows.filter((o) => o.status === "awaiting_approval").length,
        unscheduled: queueRows.filter(
          (o) => o.status === "requested" || o.status === "protocolled",
        ).length,
        today: todayRows.length,
      },
    };
  });

export const getRadiographerWorklist = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    const setting = await settingOf(db, staff.tenant_id);

    const rows = asArray(
      await db.ImagingOrder.filter(
        {
          tenant_id: staff.tenant_id,
          ...branchScope(staff),
          status: { $in: [...WORKABLE, "acquired"] },
        },
        { sort: "scheduled_at", limit: 200 },
      ),
    ).filter((o) => lagosDay(o.scheduled_at) === lagosDay() || o.status === "arrived");

    const patients = await patientsFor(db, staff.tenant_id, rows);
    const checklists = rows.length
      ? asArray(
          await db.ImagingSafetyChecklist.filter(
            { tenant_id: staff.tenant_id, order_id: { $in: rows.map((r) => r.id) } },
            { limit: 200 },
          ),
        )
      : [];
    const checklistByOrder = new Map(checklists.map((c) => [c.order_id, c]));

    return {
      setting,
      items: rows.map((order) => ({
        ...decorate(order, patients),
        checklist: checklistByOrder.get(order.id) || null,
      })),
    };
  });

export const getReportingWorklist = defineAction({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });

    let rows = asArray(
      await db.ImagingOrder.filter(
        { tenant_id: staff.tenant_id, ...branchScope(staff), status: { $in: REPORTABLE } },
        { sort: "requested_at", limit: 200 },
      ),
    );

    // A teleradiologist's list is exactly their assignment.
    if (staff.staff_role === "teleradiologist") {
      const assignments = asArray(
        await db.TeleradiologyAssignment.filter(
          { tenant_id: staff.tenant_id, radiologist_staff_id: staff.id, status: "active" },
          { limit: 20 },
        ),
      );
      const now = Date.now();
      const live = assignments.filter(
        (a) =>
          new Date(a.window_start).getTime() <= now && new Date(a.window_end).getTime() >= now,
      );
      const ids = new Set(live.flatMap((a) => a.order_ids || []));
      const modalities = new Set(live.flatMap((a) => a.modalities || []));
      rows = rows.filter((o) => ids.has(o.id) || modalities.has(o.modality));
    }

    const patients = await patientsFor(db, staff.tenant_id, rows);
    const now = Date.now();
    return {
      items: rows.map((order) => {
        const due = order.tat_due_at ? new Date(order.tat_due_at).getTime() : null;
        return {
          ...decorate(order, patients),
          overdue: due ? now > due : false,
          due_in_hours: due ? Math.round((due - now) / 3600_000) : null,
        };
      }),
    };
  });

export const getImagingStudy = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ orderId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    const order = await loadOrder(db, staff, data.orderId);
    const minimised = staff.staff_role === "teleradiologist";
    const patient = await patientOf(db, staff, order.patient_id);
    const setting = await settingOf(db, staff.tenant_id);

    const [studies, reports, checklist, findings, doses, addenda, priors, images] =
      await Promise.all([
        db.ImagingStudy.filter(
          { tenant_id: staff.tenant_id, order_id: order.id },
          { limit: 20 },
        ),
        db.RadiologyReport.filter(
          { tenant_id: staff.tenant_id, order_id: order.id },
          { sort: "-created_date", limit: 20 },
        ),
        order.checklist_id
          ? db.ImagingSafetyChecklist.get(order.checklist_id).catch(() => null)
          : Promise.resolve(null),
        db.CriticalFinding.filter(
          { tenant_id: staff.tenant_id, order_id: order.id },
          { sort: "-notified_at", limit: 10 },
        ),
        db.DoseRecord.filter(
          { tenant_id: staff.tenant_id, order_id: order.id },
          { limit: 5 },
        ),
        db.ReportAddendum.filter(
          { tenant_id: staff.tenant_id, order_id: order.id },
          { sort: "-created_at", limit: 20 },
        ),
        db.ImagingOrder.filter(
          {
            tenant_id: staff.tenant_id,
            patient_id: order.patient_id,
            modality: order.modality,
            status: { $in: ["final", "released"] },
            id: { $ne: order.id },
          },
          { sort: "-released_at", limit: 8 },
        ),
        db.ClinicalDocument.filter(
          { tenant_id: staff.tenant_id, patient_id: order.patient_id, doc_type: "result_scan" },
          { sort: "-uploaded_at", limit: 20 },
        ),
      ]);

    const reportRows = asArray(reports);
    const current = reportRows.find((r) => r.id === order.report_id) || reportRows[0] || null;
    const priorRows = asArray(priors);
    const accession = order.accession_number || order.order_number;

    await auditOrder(db, staff, order, {
      action: "read",
      purpose: "reporting",
      detail: `Study opened (accession ${accession})`,
    });

    const permissions = staff.__actor?.permissions || new Set();
    const licence = licenceState(staff);

    return {
      order: decorate(order, new Map([[patient.id, patient]])),
      patient: bannerOf(patient, minimised),
      studies: asArray(studies),
      report: current,
      reportHistory: reportRows,
      addenda: asArray(addenda),
      checklist,
      findings: asArray(findings),
      doses: asArray(doses),
      priors: priorRows.map((p) => decorate(p, new Map([[patient.id, patient]]))),
      images: asArray(images).filter((d) => (d.note || "").includes(accession)),
      setting: { viewer_url: setting.viewer_url || "", pacs_web_base: setting.pacs_web_base || "" },
      capabilities: {
        draft: permissions.has("report.draft"),
        sign:
          permissions.has("report.sign") &&
          licence.ok &&
          staff.staff_role !== "radiology_resident",
        release: permissions.has("report.release"),
        critical: permissions.has("critical.notify"),
        approve: permissions.has("imaging.approve"),
        perform: permissions.has("imaging.perform"),
        schedule: permissions.has("imaging.schedule"),
        releaseImages: permissions.has("image.release"),
        reportError: permissions.has("report.error"),
      },
      licence,
      me: { id: staff.user_id, name: staff.full_name, role: staff.staff_role },
    };
  });

export const listImagingPriors = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: z.string().min(1), modality: z.string().max(20).optional() }))
  .handler(async ({ data, context }) => {
    const { AccessError, CLINICAL_ROLES, authorize, denyForeign, loadEncounter, notFound, writeAudit, licenceState, postCharges, reverseChargesForSource, OPEN_QUEUE, REPORTABLE, WORKABLE, auditOrder, bannerOf, branchScope, checklistBlocks, decorate, ensureSeed, hoursFromNow, issueAccession, loadOrder, notify, patientOf, patientsFor, pregnancyAppliesForBand, settingOf } = await import("@/server/hospital/imagingDependencies");
    const db = context.db;
    const { staff } = await authorize(db, context.user, { module: "radiology" });
    await patientOf(db, staff, data.patientId);
    const rows = asArray(
      await db.ImagingOrder.filter(
        {
          tenant_id: staff.tenant_id,
          patient_id: data.patientId,
          ...(data.modality ? { modality: data.modality } : {}),
          status: { $in: ["final", "released"] },
        },
        { sort: "-released_at", limit: 20 },
      ),
    );
    await writeAudit(db, staff, {
      action: "read",
      resourceType: "ImagingPrior",
      resourceId: data.patientId,
      patientId: data.patientId,
      purpose: "comparison with a current study",
      detail: `Prior imaging listed${data.modality ? ` (${data.modality})` : ""}`,
    });
    return { priors: rows };
  });