import "server-only";
import { appOrigin } from "@/server/mail";

// The one layout every HospitalOS email uses. renderEmail() returns { body, html } for
// sendEmail: a plain-text version for clients that want it, and branded HTML built from tables
// with inline styles, which is what email clients (Gmail, Outlook, Apple Mail) render reliably.
//
//   renderEmail({
//     preheader: "Shown in the inbox after the subject",
//     heading: "Your sign-in code",
//     paragraphs: ["Enter this code to finish signing in."],
//     code: "123456",                          // optional: a big one-time code
//     codeNote: "Expires in 10 minutes",         // optional: the line under the code
//     button: { label: "Reset password", url }, // optional: one call to action
//     details: [["Facility", "St Mary's"]],     // optional: a label/value table
//     note: "Small print, e.g. why they got it", // optional
//   })

const BRAND = {
  teal: "#0f5f53",
  mint: "#30b59b",
  ink: "#0f2421",
  text: "#334743",
  muted: "#6b7d79",
  line: "#e3ebe9",
  page: "#f3f6f5",
  tint: "#eaf6f2",
};

const FONT = "'Poppins','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const HEADING_FONT = "'Montserrat','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'IBM Plex Mono',SFMono-Regular,Menlo,Consolas,monospace";

const escape = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Images must come from a public https address: local development falls back to the live site.
function assetOrigin() {
  if (process.env.EMAIL_ASSET_ORIGIN) return process.env.EMAIL_ASSET_ORIGIN.replace(/\/+$/, "");
  const origin = appOrigin();
  return origin.startsWith("https://") ? origin : "https://www.hospitalos.com.ng";
}

function plainText({ heading, paragraphs = [], code, button, details = [], note }) {
  const lines = [heading, ""];
  for (const p of paragraphs) lines.push(p, "");
  if (code) lines.push(`Your code: ${code}`, "");
  if (details.length) {
    const width = Math.max(...details.map(([label]) => label.length));
    for (const [label, value] of details) lines.push(`${`${label}:`.padEnd(width + 2)}${value}`);
    lines.push("");
  }
  if (button) lines.push(`${button.label}: ${button.url}`, "");
  if (note) lines.push(note, "");
  lines.push("-- ", "HospitalOS · The hospital information system built for Nigeria", appOrigin());
  return lines.join("\n");
}

function codeBlock(code, codeNote) {
  return `
    <tr><td style="padding:8px 40px 8px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${BRAND.tint};border:1px solid #cdebe2;border-radius:14px;">
        <tr><td align="center" style="padding:22px 16px 8px;font-family:${MONO};font-size:38px;line-height:44px;font-weight:600;letter-spacing:10px;color:${BRAND.teal};">${escape(code)}</td></tr>
        <tr><td align="center" style="padding:0 16px 18px;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.muted};">${escape(codeNote)}</td></tr>
      </table>
    </td></tr>`;
}

function buttonBlock({ label, url }) {
  const href = escape(url);
  return `
    <tr><td style="padding:12px 40px 8px;">
      <table role="presentation" cellspacing="0" cellpadding="0"><tr>
        <td style="border-radius:999px;background:${BRAND.teal};">
          <a href="${href}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${escape(label)} &rarr;</a>
        </td>
      </tr></table>
      <p style="margin:16px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.muted};">
        Button not working? Paste this link into your browser:<br>
        <a href="${href}" target="_blank" style="color:${BRAND.teal};word-break:break-all;">${href}</a>
      </p>
    </td></tr>`;
}

function detailsBlock(details) {
  const rows = details
    .map(
      ([label, value], i) => `
        <tr>
          <td valign="top" style="padding:10px 14px;${i ? `border-top:1px solid ${BRAND.line};` : ""}font-family:${FONT};font-size:13px;line-height:20px;color:${BRAND.muted};width:34%;">${escape(label)}</td>
          <td valign="top" style="padding:10px 14px;${i ? `border-top:1px solid ${BRAND.line};` : ""}font-family:${FONT};font-size:14px;line-height:20px;color:${BRAND.ink};font-weight:500;white-space:pre-wrap;">${escape(value)}</td>
        </tr>`,
    )
    .join("");
  return `
    <tr><td style="padding:8px 40px 8px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid ${BRAND.line};border-radius:12px;">${rows}</table>
    </td></tr>`;
}

export function renderEmail(options) {
  const { preheader = "", heading, paragraphs = [], code, codeNote = "Expires in 10 minutes · works once", button, details = [], note } = options;
  const assets = assetOrigin();
  const site = appOrigin();
  const year = new Date().getFullYear();

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escape(heading)}</title>
<style>
  @media (max-width: 620px) {
    .card { border-radius: 0 !important; }
    .pad { padding-left: 24px !important; padding-right: 24px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${BRAND.page};-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escape(preheader)}${"&#8204;&nbsp;".repeat(40)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${BRAND.page};">
    <tr><td align="center" style="padding:32px 12px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">

        <tr><td style="padding:0 8px 20px;">
          <table role="presentation" cellspacing="0" cellpadding="0"><tr>
            <td style="padding-right:10px;"><img src="${assets}/apple-icon.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px;"></td>
            <td style="font-family:${HEADING_FONT};font-size:18px;line-height:22px;font-weight:700;color:${BRAND.ink};letter-spacing:-0.2px;">HospitalOS</td>
          </tr></table>
        </td></tr>

        <tr><td class="card" style="background:#ffffff;border:1px solid ${BRAND.line};border-radius:18px;overflow:hidden;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr><td style="height:5px;line-height:5px;font-size:0;background:${BRAND.mint};background-image:linear-gradient(90deg,${BRAND.mint},${BRAND.teal},#e9a23b);">&nbsp;</td></tr>
            <tr><td class="pad" style="padding:34px 40px 6px;">
              <h1 style="margin:0;font-family:${HEADING_FONT};font-size:24px;line-height:32px;font-weight:700;color:${BRAND.ink};letter-spacing:-0.3px;">${escape(heading)}</h1>
            </td></tr>
            ${paragraphs
              .map(
                (p) =>
                  `<tr><td class="pad" style="padding:10px 40px 4px;font-family:${FONT};font-size:15px;line-height:24px;color:${BRAND.text};">${escape(p)}</td></tr>`,
              )
              .join("")}
            ${code ? codeBlock(code, codeNote) : ""}
            ${details.length ? detailsBlock(details) : ""}
            ${button ? buttonBlock(button) : ""}
            ${
              note
                ? `<tr><td class="pad" style="padding:18px 40px 0;"><div style="border-top:1px solid ${BRAND.line};"></div></td></tr>
                   <tr><td class="pad" style="padding:16px 40px 0;font-family:${FONT};font-size:13px;line-height:20px;color:${BRAND.muted};">${escape(note)}</td></tr>`
                : ""
            }
            <tr><td style="padding:0 0 34px;"></td></tr>
          </table>
        </td></tr>

        <tr><td align="center" style="padding:22px 16px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${BRAND.muted};">
          HospitalOS &middot; The hospital information system built for Nigeria<br>
          <a href="${escape(site)}" target="_blank" style="color:${BRAND.muted};text-decoration:underline;">${escape(site.replace(/^https?:\/\//, ""))}</a>
          &nbsp;&middot;&nbsp; &copy; ${year} HospitalOS
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { body: plainText(options), html };
}
