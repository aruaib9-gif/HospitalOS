import { useEffect } from "react";
import { Printer } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { getTicketSlip } from "@/lib/hospital/flowBoard";
import { useFlowAction } from "@/lib/hospital/flowQueries";
import { formatDateTime } from "@/lib/hospital/format";
import { qrSvg } from "@/lib/qr";

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function print(slip, qr) {
  const page = window.open("", "_blank", "width=360,height=560");
  if (!page) return;
  page.document.write(`<!doctype html><title>${escapeHtml(slip.ticket_number)}</title>
    <style>@page{margin:4mm}body{font:14px sans-serif;text-align:center;margin:0 auto;max-width:72mm}h1{font-size:40px;margin:6px 0}svg{width:44mm}p{margin:4px 0}</style>
    <p>${escapeHtml(slip.facility)}</p><h1>${escapeHtml(slip.ticket_number)}</h1><p>${escapeHtml(formatDateTime(slip.arrived_at))}</p>
    ${qr}<p>Scan to follow your visit on your phone.</p><p>Keep this ticket. The link works until midnight.</p>`);
  page.document.close();
  page.focus();
  page.print();
}

// The printed ticket: number, QR code and nothing that identifies the patient.
export default function TicketSlip({ journeyId }) {
  const load = useFlowAction(getTicketSlip);
  const { mutate } = load;
  useEffect(() => mutate({ journeyId }), [mutate, journeyId]);

  if (load.error) return <ErrorNote error={load.error} />;
  if (!load.data) return <div className="mx-auto h-40 w-40 animate-pulse rounded-lg bg-muted" />;
  const link = `${window.location.origin}${load.data.path}`;
  const qr = qrSvg(link);

  return (
    <div className="space-y-3 text-center">
      <img src={`data:image/svg+xml,${encodeURIComponent(qr)}`} alt="QR code for the patient's visit page" className="mx-auto h-40 w-40" />
      <p className="text-[12px] text-muted-foreground">The patient scans this to follow their visit. It works until midnight.</p>
      <div className="flex justify-center gap-2">
        <Button variant="outline" onClick={() => print(load.data, qr)}>
          <Printer className="h-3.5 w-3.5" />
          Print ticket
        </Button>
        <Button variant="ghost" onClick={() => window.open(link, "_blank", "noopener")}>
          Open page
        </Button>
      </div>
    </div>
  );
}
