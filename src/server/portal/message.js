import "server-only";
// Every message to a patient goes through sendToPatient: it finds who may be
// told, obeys the patient's choices, and picks a channel that really works.
import { after } from "next/server";
import { asList } from "@/server/hospital/access";
import { PREFERENCE_DEFAULT, pickChannel } from "@/lib/hospital/bookingCore";
import { cached } from "@/server/hospital/cache";
import { clinicHidden, effectiveScope, hidesConfidential, proxyLive } from "@/lib/portal/portalCore";
import { nameOf, notify, portalSetting, today } from "@/server/portal/portal";

// Text providers, one per channel: `sms` and `whatsapp`, each
// async ({ to, text }) => ({ success }). None is connected yet, so those
// channels are skipped and nobody is told a text is coming.
const TEXT_SENDERS = {};

export const canText = () => !!TEXT_SENDERS.sms;
export const sendSms = (message) => TEXT_SENDERS.sms(message);
export const connectedChannels = () => new Set(["email", ...Object.keys(TEXT_SENDERS)]);

// Never anything clinical: the words wait behind sign-in.
const SAFE_TEXT = "You have a new message from your hospital. Log in to your patient portal to view it.";

export async function preferenceOf(db, tenantId, patientId) {
  const row = asList(await db.PatientPreference.filter({ tenant_id: tenantId, patient_id: patientId }, { sort: "created_date", limit: 1 }))[0];
  return { ...PREFERENCE_DEFAULT, ...row };
}

// The patient, their parent or legal authority, and a caregiver who booked it.
const audience = (db, patientId) =>
  cached(`portal-audience:${patientId}`, 30, async () => {
    const [links, proxies] = await Promise.all([
      db.PortalLink.filter({ patient_id: patientId, status: "active" }, { limit: 5 }),
      db.ProxyRelationship.filter({ patient_id: patientId, status: "active" }, { limit: 20 }),
    ]);
    return { links: asList(links), proxies: asList(proxies) };
  });

/**
 * about: a row with tenant_id, patient_id, clinic_id and (if booked) booked_by_id
 * message: { category: "service" | "reminder" | "visit" | "marketing", kind, text, clinical }
 * clinical: about results, medicines or documents. Only people with full access
 * hear of it, and never a parent once confidential services are hidden.
 */
export async function sendToPatient(db, about, { category, kind, text, clinical = false }) {
  const { links, proxies } = await audience(db, about.patient_id);
  const live = proxies.filter((p) => proxyLive(p, today()) && (clinical || p.type !== "caregiver" || p.proxy_user_id === about.booked_by_id));
  if (!links.length && !live.length) return 0;

  const channel = pickChannel(await preferenceOf(db, about.tenant_id, about.patient_id), category, connectedChannels());
  if (!channel) return 0;

  const patient = await db.Patient.get(about.patient_id);
  if (patient.status === "deceased") return 0;
  const setting = await portalSetting(db, about.tenant_id);
  const people = [];
  for (const link of links) {
    const account = await db.PortalAccount.get(link.account_id);
    people.push({ userId: account.user_id, email: account.email, text });
  }
  for (const p of live) {
    if (about.clinic_id && clinicHidden(p.type, patient.birth_date, about.clinic_id, today(), setting)) continue;
    if (clinical && (effectiveScope(p, patient.birth_date, today(), setting) !== "full" || hidesConfidential(p.type, patient.birth_date, today(), setting))) continue;
    people.push({ userId: p.proxy_user_id, email: p.proxy_email, text: `${nameOf(patient)}: ${text}` });
  }
  for (const [index, person] of people.entries()) {
    const message = { ...person, tenantId: about.tenant_id, kind, channel };
    if (channel === "portal") message.send = null;
    // A text goes to the one number on the record, so it is sent once.
    else if (channel !== "email") message.send = index === 0 && patient.phone ? () => TEXT_SENDERS[channel]({ to: patient.phone, text: SAFE_TEXT }) : null;
    await notify(db, message);
  }
  return people.length;
}

// Live-queue news. Sent after the response so a room never waits for an email.
const VISIT_NEWS = new Set(["nearly_next", "called", "unblocked", "results_ready", "completed"]);

export function sendVisitNews(db, notices) {
  const news = notices.filter((n) => n.audience === "patient" && VISIT_NEWS.has(n.kind));
  if (!news.length) return;
  after(
    (async () => {
      for (const n of news) await sendToPatient(db, n, { category: "visit", kind: n.kind, text: n.text });
    })().catch((error) => console.error("visit message not sent", error)),
  );
}
