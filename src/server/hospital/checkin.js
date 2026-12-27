import "server-only";
// Check-in, shared by the reception desk and the patient portal: one encounter,
// exactly one active queue ticket, and the visit journey.
import { asList, writeAudit } from "@/server/hospital/access";
import { depositBalanceOf } from "@/server/hospital/account";
import { lagosDay } from "@/lib/hospital/bookingCore";
import { startJourney } from "@/server/hospital/flow";

export const ACTIVE_TICKET = ["waiting_triage", "triaged", "waiting_doctor", "called", "in_consultation"];

// Transfers nobody has confirmed yet are left out.
export const heldOnAccount = depositBalanceOf;

export async function issueTicket(db, staff, { patient, clinic, appointment = null, clinicianId, clientRef, templateKey }) {
  const today = lagosDay();
  const existing = asList(
    await db.QueueTicket.filter(
      {
        tenant_id: staff.tenant_id,
        patient_id: patient.id,
        clinic_id: clinic.id,
        queue_date: today,
        status: { $in: ACTIVE_TICKET },
      },
      { limit: 1 },
    ),
  );
  if (existing.length) {
    return { existing: true, ticket: existing[0], encounter: null, prepay: null };
  }

  const branchId = appointment?.branch_id || clinic.branch_id || staff.branch_id || (staff.branchIds ? staff.branchIds[0] : "");
  const now = new Date().toISOString();

  const encounter = await db.Encounter.create({
    tenant_id: staff.tenant_id,
    branch_id: branchId,
    patient_id: patient.id,
    encounter_number: `OPD-${Date.now().toString(36).toUpperCase()}`,
    type: "opd",
    department: clinic.name,
    clinician_id: appointment?.clinician_id || clinicianId || "",
    clinician_name: appointment?.clinician_name || "",
    status: "waiting",
    triage: "routine",
    chief_complaint: appointment?.reason || "",
    started_at: now,
  });

  const issued = await db.QueueTicket.count({
    tenant_id: staff.tenant_id,
    clinic_id: clinic.id,
    queue_date: today,
  });
  const sequence = issued + 1;
  const ticketNumber = `${(clinic.code || "OPD").toUpperCase()}-${String(sequence).padStart(3, "0")}`;

  const ticket = await db.QueueTicket.create({
    tenant_id: staff.tenant_id,
    branch_id: branchId,
    clinic_id: clinic.id,
    clinic_name: clinic.name,
    clinic_code: (clinic.code || "OPD").toUpperCase(),
    patient_id: patient.id,
    encounter_id: encounter.id,
    appointment_id: appointment?.id || "",
    ticket_number: ticketNumber,
    queue_date: today,
    sequence,
    priority_level: 4,
    priority_label: "green",
    status: "waiting_triage",
    chief_complaint: appointment?.reason || "",
    checked_in_at: now,
    checked_in_by_name: staff.full_name,
    client_ref: clientRef || "",
  });

  if (appointment) {
    await db.Appointment.update(appointment.id, {
      status: "arrived",
      arrived_at: now,
      queue_ticket_id: ticket.id,
      encounter_id: encounter.id,
    });
  }

  await writeAudit(db, staff, {
    action: "create",
    resourceType: "QueueTicket",
    resourceId: ticket.id,
    patientId: patient.id,
    patientMrn: patient.mrn || "",
    purpose: "check-in",
    detail: `${ticketNumber} issued at ${clinic.name}${appointment ? " from a booked appointment" : " as a walk-in"}`,
  });

  // Step 8 hook: the payer check happens here, but never blocks triage.
  const held = await heldOnAccount(db, staff.tenant_id, patient.id);
  const prepay = {
    payer_type: patient.payer_type || "self_pay",
    hmo_name: patient.hmo_name || "",
    deposit_balance_kobo: held,
    needs_prepayment: (patient.payer_type || "self_pay") === "self_pay" && held <= 0,
  };

  const journey = await startJourney(db, staff, { patient, encounter, ticket, clinic, appointment, templateKey });

  return { existing: false, ticket, encounter, prepay, journey_id: journey.id };
}
