import { useState } from "react";
import { Printer } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import { newEntranceCode } from "@/lib/portal/portalReview";
import { usePortalAction } from "@/lib/portal/usePortal";
import { qrSvg } from "@/lib/qr";

function print(qr) {
  const page = window.open("", "_blank", "width=700,height=900");
  if (!page) return;
  page.document.write(`<!doctype html><title>Entrance check-in code</title>
    <style>@page{margin:15mm}body{font:22px sans-serif;text-align:center}h1{font-size:48px;margin:10mm 0 4mm}svg{width:120mm}</style>
    <h1>Check in here</h1><p>Have an appointment? Scan this with your phone camera.</p>${qr}<p>No phone? Please go to reception.</p>`);
  page.document.close();
  page.focus();
  page.print();
}

export default function EntranceCode({ token }) {
  const [asking, setAsking] = useState(false);
  const renew = usePortalAction(newEntranceCode, () => setAsking(false));
  const qr = token ? qrSvg(`${window.location.origin}/portal/arrive#${token}`) : "";

  return (
    <Panel title="Entrance check-in code" bodyClassName="space-y-4 p-5 text-[13px]">
      <p className="text-muted-foreground">Print this and put it where patients come in. Scanning it shows they are at the hospital. Anyone can photograph it, so make a new one if it is being misused.</p>
      {qr && <img src={`data:image/svg+xml,${encodeURIComponent(qr)}`} alt="Entrance check-in code" className="h-40 w-40" />}
      {asking && <p>Every printed copy of the current code stops working. Print the new one straight away.</p>}
      <ErrorNote error={renew.error} />
      <div className="flex gap-2">
        {qr && !asking && (
          <Button variant="outline" onClick={() => print(qr)}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
        )}
        {token && !asking ? (
          <Button variant="ghost" onClick={() => setAsking(true)}>
            Replace code
          </Button>
        ) : (
          <Button disabled={renew.isPending} onClick={() => renew.mutate()}>
            {token ? "Replace it" : "Make a code"}
          </Button>
        )}
        {asking && (
          <Button variant="ghost" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        )}
      </div>
    </Panel>
  );
}
