import { Printer } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { formatCode } from "@/lib/portal/portalCore";
import { qrSvg } from "@/lib/qr";

function print(code, expiresAt, qr) {
  const page = window.open("", "_blank", "width=360,height=600");
  if (!page) return;
  page.document.write(`<!doctype html><title>Patient portal code</title>
    <style>@page{margin:4mm}body{font:15px sans-serif;text-align:center;margin:0 auto;max-width:72mm}h1{font-size:26px;letter-spacing:1px;margin:8px 0}svg{width:46mm}p{margin:6px 0}</style>
    <p><b>Patient portal</b></p>${qr}<h1>${code}</h1>
    <p>Scan, or open ${window.location.host}/portal/activate</p>
    <p>You also need the patient's date of birth.</p>
    <p>Works once, until ${formatDateTime(expiresAt)}. Keep it private.</p>`);
  page.document.close();
  page.focus();
  page.print();
}

// A one-time code, shown once. The code sits after the # in the link, a part
// browsers never send to a server, so it stays out of every log.
export default function CodeCard({ result, note }) {
  const code = formatCode(result.code);
  const qr = qrSvg(`${window.location.origin}/portal/activate#${code}`);
  return (
    <div className="rounded-xl border border-border bg-card p-5 text-center">
      <img src={`data:image/svg+xml,${encodeURIComponent(qr)}`} alt="QR code that opens the activation page" className="mx-auto h-40 w-40" />
      <p className="mt-3 font-mono text-[24px] font-semibold tracking-wide">{code}</p>
      <p className="mt-1 text-[14px] text-muted-foreground">
        Works once, until {formatDateTime(result.expires_at)}. {note}
      </p>
      <Button variant="outline" className="mt-3 h-11 px-4 text-[14px]" onClick={() => print(code, result.expires_at, qr)}>
        <Printer className="h-4 w-4" />
        Print
      </Button>
    </div>
  );
}
