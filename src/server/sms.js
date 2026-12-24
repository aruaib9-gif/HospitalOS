import "server-only";

// Outbound text messages, for sign-in codes. Pick a provider with SMS_PROVIDER:
//
//   termii  (Nigeria)  TERMII_API_KEY, TERMII_SENDER_ID, optional TERMII_CHANNEL (default "dnd",
//                      which reaches numbers on the Do-Not-Disturb list) and TERMII_BASE_URL
//   twilio             TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID)
//
// Without a provider (local development) messages are printed to the server log instead.

export function smsProvider() {
  const name = String(process.env.SMS_PROVIDER || "").toLowerCase();
  if (name === "termii" && process.env.TERMII_API_KEY) return "termii";
  if (name === "twilio" && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) return "twilio";
  return null;
}

// Text-message MFA is offered when a provider is configured, or always outside production
// (codes then appear in the server log).
export const smsAvailable = () => !!smsProvider() || process.env.NODE_ENV !== "production";

// Normalises to E.164. A local Nigerian number (0803…) becomes +234803…; set SMS_DEFAULT_COUNTRY_CODE
// to use another country's code for numbers written without one.
export function normalizePhone(input) {
  let digits = String(input || "").trim().replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith("+")) {
    const cc = String(process.env.SMS_DEFAULT_COUNTRY_CODE || "234").replace(/\D/g, "");
    digits = `+${cc}${digits.replace(/^0+/, "")}`;
  }
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export const maskPhone = (phone) => (phone ? `${phone.slice(0, 4)}•••••${phone.slice(-3)}` : "");

async function sendTermii(to, body) {
  const base = (process.env.TERMII_BASE_URL || "https://v3.api.termii.com").replace(/\/+$/, "");
  const res = await fetch(`${base}/api/sms/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TERMII_API_KEY,
      to: to.replace(/^\+/, ""),
      from: process.env.TERMII_SENDER_ID || "HospitalOS",
      sms: body,
      type: "plain",
      channel: process.env.TERMII_CHANNEL || "dnd",
    }),
  });
  if (!res.ok) throw new Error(`Termii refused the message (${res.status})`);
}

async function sendTwilio(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const form = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  else form.set("From", process.env.TWILIO_FROM || "");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form,
  });
  if (!res.ok) throw new Error(`Twilio refused the message (${res.status})`);
}

export async function sendSms(to, body) {
  const provider = smsProvider();
  if (!provider) {
    if (process.env.NODE_ENV === "production") throw new Error("Text messages are not configured.");
    console.info(`\n[sms] To: ${to}\n${body}\n`);
    return { delivered: false, logged: true };
  }
  if (provider === "termii") await sendTermii(to, body);
  else await sendTwilio(to, body);
  return { delivered: true };
}
