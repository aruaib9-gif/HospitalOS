import "server-only";
import nodemailer from "nodemailer";

// Outbound email. Senders, in order of preference:
//   Resend  RESEND_API_KEY (https://resend.com; MAIL_FROM must use a domain verified there)
//   SMTP    SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS
// Without either (local development) messages are printed to the server log instead, so
// sign-up codes and reset links can still be followed.

const from = () => process.env.MAIL_FROM || "HospitalOS <no-reply@localhost>";

async function sendResend({ to, subject, body, html, replyTo }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: from(),
      to: [to],
      subject,
      text: body,
      ...(html ? { html } : {}),
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(`Resend refused the email (${res.status}${detail?.message ? `: ${detail.message}` : ""})`);
  }
  return { delivered: true };
}

let transport;

function getTransport() {
  if (!process.env.SMTP_HOST) return null;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

export async function sendEmail({ to, subject, body, html, replyTo }) {
  if (!to) throw new Error("sendEmail: missing recipient");
  if (process.env.RESEND_API_KEY) return sendResend({ to, subject, body, html, replyTo });
  const smtp = getTransport();
  if (!smtp) {
    console.info(`\n[mail] To: ${to}\n[mail] Subject: ${subject}\n${body}\n`);
    return { delivered: false, logged: true };
  }
  await smtp.sendMail({
    from: from(),
    to,
    subject,
    text: body,
    html,
    replyTo,
  });
  return { delivered: true };
}

// The app's public origin: APP_URL, else Vercel's production domain, else local development.
export function appOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

export function appUrl(path = "/") {
  const base = appOrigin();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
