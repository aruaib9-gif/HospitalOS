import { useState } from "react";
import { Printer } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";

const esc = (value) =>
  String(value ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

function receiptHtml({ width, facilityName, payment, patientName, mrn, invoiceNumber, lines }) {
  const page = width === "80mm" ? "80mm auto" : "A4";
  const body = (lines || [])
    .map(
      (line) =>
        `<tr><td>${esc(line.name)}</td><td class="r">${esc(formatMoney(line.line_total_kobo))}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(payment.receipt_number)}</title>
<style>
  @page { size: ${page}; margin: ${width === "80mm" ? "4mm" : "16mm"}; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; color:#111; margin:0; }
  .wrap { width: ${width === "80mm" ? "72mm" : "100%"}; font-size: ${width === "80mm" ? "10px" : "13px"}; }
  h1 { font-size: ${width === "80mm" ? "13px" : "18px"}; margin:0 0 2px; }
  .muted { color:#555; font-size: ${width === "80mm" ? "9px" : "11px"}; }
  table { width:100%; border-collapse: collapse; margin-top:8px; }
  td { padding: 2px 0; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; }
  .rule { border-top:1px solid #999; margin:8px 0; }
  .total { font-weight:700; font-size:${width === "80mm" ? "12px" : "15px"}; }
</style></head><body><div class="wrap">
  <h1>${esc(facilityName || "Hospital")}</h1>
  <div class="muted">Payment receipt${width === "80mm" ? "" : " — patient copy"}</div>
  <div class="rule"></div>
  <table>
    <tr><td>Receipt</td><td class="r">${esc(payment.receipt_number)}</td></tr>
    <tr><td>Date</td><td class="r">${esc(formatDateTime(payment.received_at))}</td></tr>
    <tr><td>Patient</td><td class="r">${esc(patientName)}</td></tr>
    ${payment.payer_name ? `<tr><td>Paid by</td><td class="r">${esc(payment.payer_name)}</td></tr>` : ""}
    <tr><td>MRN</td><td class="r">${esc(mrn)}</td></tr>
    ${invoiceNumber ? `<tr><td>Invoice</td><td class="r">${esc(invoiceNumber)}</td></tr>` : ""}
    <tr><td>Method</td><td class="r">${esc(String(payment.funding || "").replace(/_/g, " "))}</td></tr>
    ${payment.reference ? `<tr><td>Reference</td><td class="r">${esc(payment.reference)}</td></tr>` : ""}
    <tr><td>Taken by</td><td class="r">${esc(payment.received_by_name)}</td></tr>
  </table>
  <div class="rule"></div>
  <table>
    ${
      body ||
      `<tr><td>${esc(payment.type === "deposit" ? "Deposit held on account" : payment.type === "refund" ? "Refund paid out" : "Payment received")}</td><td class="r"></td></tr>`
    }
  </table>
  <div class="rule"></div>
  <table><tr><td class="total">Amount</td><td class="total r">${esc(formatMoney(payment.amount_kobo))}</td></tr></table>
  ${payment.note ? `<p class="muted">${esc(payment.note)}</p>` : ""}
  <p class="muted">${payment.type === "deposit" ? "Held on account, not revenue until used." : "Thank you."}</p>
</div></body></html>`;
}

export default function ReceiptDialog({
  payment,
  patientName,
  mrn,
  invoiceNumber,
  lines = [],
  facilityName,
  trigger,
}) {
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState("a4");

  const print = () => {
    const html = receiptHtml({
      width,
      facilityName,
      payment,
      patientName,
      mrn,
      invoiceNumber,
      lines,
    });
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => document.body.removeChild(frame), 1500);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Receipt {payment.receipt_number}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            {patientName} · {formatMoney(payment.amount_kobo)} by{" "}
            {String(payment.funding || "").replace(/_/g, " ")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-4 text-[12px]">
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Facility</span>
            <span className="font-medium">{facilityName || "—"}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Date</span>
            <span>{formatDateTime(payment.received_at)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Patient</span>
            <span>
              {patientName} <span className="font-mono text-[10px] text-muted-foreground">{mrn}</span>
            </span>
          </div>
          {invoiceNumber && (
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Invoice</span>
              <span className="font-mono text-[11px]">{invoiceNumber}</span>
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-border pt-1.5">
            <span className="text-muted-foreground">Amount</span>
            <span className="font-medium tnum">{formatMoney(payment.amount_kobo)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Taken by</span>
            <span>{payment.received_by_name || "—"}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1 rounded-lg border border-border p-0.5">
            {["a4", "80mm"].map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => setWidth(size)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  width === size ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {size === "a4" ? "A4" : "80 mm"}
              </button>
            ))}
          </div>
          <Button onClick={print}>
            <Printer className="h-3.5 w-3.5" strokeWidth={2} />
            Print receipt
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}