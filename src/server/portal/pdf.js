import "server-only";
// The PDFs patients and staff download. Made on the server, so the watermark
// cannot be left off in the browser.
import { formatMoney } from "@/lib/hospital/format";
import { qrMatrix } from "@/lib/qr";
import { appUrl } from "@/server/mail";
import { DOCUMENT_KINDS } from "@/lib/portal/documentCore";

const LEFT = 20;
const RIGHT = 190;
const BOTTOM = 268;

// The built-in PDF letters have no dotted vowels or naira sign.
const plain = (text) =>
  String(text ?? "")
    .replace(/₦/g, "NGN ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff]/g, " ");

export const longDate = (iso) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long", year: "numeric" });

export async function sheet({ facility, title }) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  let y = 22;
  const api = {
    pdf,
    text(value, { size = 11, bold = false, gap = 2 } = {}) {
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(size);
      for (const line of pdf.splitTextToSize(plain(value), RIGHT - LEFT)) {
        if (y > BOTTOM) {
          pdf.addPage();
          y = 22;
          pdf.setFont("helvetica", bold ? "bold" : "normal");
          pdf.setFontSize(size);
        }
        pdf.text(line, LEFT, y);
        y += size * 0.48;
      }
      y += gap;
    },
    row(left, right, bold = false) {
      if (y > BOTTOM) {
        pdf.addPage();
        y = 22;
      }
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(11);
      const lines = pdf.splitTextToSize(plain(left), 120);
      pdf.text(lines, LEFT, y);
      pdf.text(plain(right), RIGHT, y, { align: "right" });
      y += lines.length * 5.3 + 1.7;
    },
    space(mm) {
      y += mm;
    },
    // Keeps a block together on one page.
    room(mm) {
      if (y + mm > BOTTOM + 6) {
        pdf.addPage();
        y = 22;
      }
      return y;
    },
  };
  api.text(facility.name, { size: 15, bold: true, gap: 1 });
  api.text([facility.address, facility.phone].filter(Boolean).join(", "), { size: 9.5, gap: 8 });
  api.text(title, { size: 18, bold: true, gap: 5 });
  return api;
}

export function finish(pdf, mark) {
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal");
    if (mark) {
      pdf.setGState(new pdf.GState({ opacity: 0.13 }));
      pdf.setFontSize(Math.min(26, 1150 / mark.length));
      for (const top of [110, 190, 270]) pdf.text(plain(mark), 35, top, { angle: 30 });
      pdf.setGState(new pdf.GState({ opacity: 1 }));
    }
    pdf.setTextColor(110);
    pdf.setFontSize(8.5);
    if (mark) pdf.text(plain(mark), LEFT, 286);
    pdf.text(`Page ${page} of ${pages}`, RIGHT, 286, { align: "right" });
    pdf.setTextColor(0);
  }
  return Buffer.from(pdf.output("arraybuffer")).toString("base64");
}

export const patientMark = (name) => `Patient copy, ${name}, ${longDate(new Date().toISOString())}`;

export async function documentPdf({ facility, doc, patient, mark }) {
  const page = await sheet({ facility, title: DOCUMENT_KINDS[doc.kind] });
  page.row("Patient", patient.name);
  page.row("Hospital number", patient.mrn);
  if (patient.birth_date) page.row("Date of birth", longDate(patient.birth_date));
  page.row("Date signed", longDate(doc.signed_at));
  if (doc.valid_from) page.row("From", longDate(doc.valid_from));
  if (doc.valid_to) page.row("Until", longDate(doc.valid_to));
  page.space(5);
  page.text(doc.body, { gap: 8 });
  page.room(doc.token ? 52 : 18);
  page.text(`Signed electronically by ${doc.signed_by_name}`, { bold: true, gap: 0 });
  if (doc.signed_by_licence) page.text(`Licence ${doc.signed_by_licence}`, { size: 9.5 });
  if (doc.token) {
    const top = page.room(38);
    const cell = 0.75;
    qrMatrix(appUrl(`/verify/${doc.token}`)).forEach((cells, r) => cells.forEach((dark, c) => dark && page.pdf.rect(LEFT + c * cell, top + r * cell, cell + 0.02, cell + 0.02, "F")));
    page.pdf.setFont("helvetica", "normal");
    page.pdf.setFontSize(9.5);
    page.pdf.text(["Scan to check that this is genuine.", "The page shows only the name, date,", "type of document and if it is valid."], LEFT + 34, top + 8);
  }
  return finish(page.pdf, mark);
}

const patientRows = (page, patient) => {
  page.row("Patient", patient.name);
  page.row("Hospital number", patient.mrn);
};

export async function billPdf({ facility, bill, patient, mark }) {
  const page = await sheet({ facility, title: "Bill" });
  patientRows(page, patient);
  if (bill.numbers.length) page.row("Bill number", bill.numbers.join(", "));
  page.row("Date", longDate(bill.at));
  page.space(5);
  for (const line of bill.lines) {
    page.row(line.quantity > 1 ? `${line.name}, ${line.quantity} at ${formatMoney(line.unit_kobo)}` : line.name, formatMoney(line.full_kobo));
    if (line.covered_kobo > 0) page.text(`${line.covered_by} pays ${formatMoney(line.covered_kobo)}. You pay ${formatMoney(line.me_kobo)}.`, { size: 9.5, gap: 3 });
  }
  page.space(3);
  if (bill.covered_kobo > 0) page.row("Paid by cover or package", formatMoney(bill.covered_kobo));
  if (bill.discount_kobo > 0) page.row("Discount", `-${formatMoney(bill.discount_kobo)}`);
  page.row("Your part", formatMoney(bill.total_kobo), true);
  page.row("Paid", formatMoney(bill.paid_kobo));
  page.row("Left to pay", formatMoney(bill.balance_kobo), true);
  return finish(page.pdf, mark);
}

export async function receiptPdf({ facility, receipt, patient, mark }) {
  const page = await sheet({ facility, title: "Receipt" });
  page.row("Receipt number", receipt.number);
  page.row("Date", longDate(receipt.at));
  patientRows(page, patient);
  page.row("Paid by", receipt.payer);
  page.row("How", receipt.how);
  if (receipt.reference) page.row("Reference", receipt.reference);
  page.space(5);
  for (const line of receipt.lines) page.row(line.name, formatMoney(line.amount_kobo));
  page.space(3);
  page.row("Total paid", formatMoney(receipt.total_kobo), true);
  return finish(page.pdf, mark);
}

export async function statementPdf({ facility, statement, from, to, patient, mark }) {
  const page = await sheet({ facility, title: "Statement of account" });
  patientRows(page, patient);
  page.row("Period", `${longDate(from)} to ${longDate(to)}`);
  page.space(5);
  page.row(`Owed at the start`, formatMoney(statement.opening.owed_kobo), true);
  page.row("Deposit at the start", formatMoney(statement.opening.deposit_kobo));
  page.space(3);
  for (const r of statement.rows) {
    page.row(`${longDate(r.at)}  ${r.text}${r.ref ? ` (${r.ref})` : ""}`, formatMoney(r.kind === "charge" ? r.owed : r.kind === "discount" ? r.owed : r.amount_kobo));
    if (r.covered_kobo > 0) page.text(`Full price ${formatMoney(r.full_kobo)}. Cover or package pays ${formatMoney(r.covered_kobo)}.`, { size: 9.5, gap: 1 });
    page.text(`Owed after this ${formatMoney(r.owed_after_kobo)}${r.deposit ? `. Deposit after this ${formatMoney(r.deposit_after_kobo)}` : ""}`, { size: 9.5, gap: 3 });
  }
  if (!statement.rows.length) page.text("No charges or payments in this period.");
  page.space(3);
  page.row("Owed at the end", formatMoney(statement.closing.owed_kobo), true);
  page.row("Deposit at the end", formatMoney(statement.closing.deposit_kobo), true);
  return finish(page.pdf, mark);
}
