import { Download } from "lucide-react";
import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { savePdf } from "@/lib/portal/saveFile";
import { usePortalAction } from "@/lib/portal/usePortal";

// The server refuses without a recent sign-in; the error then offers one.
export default function DownloadButton({ serverFn, request, label = "Download PDF" }) {
  const download = usePortalAction(serverFn, savePdf);
  return (
    <div className="mt-3 space-y-2">
      <Button variant="outline" className="h-12 px-4 text-[16px]" disabled={download.isPending} onClick={() => download.mutate(request)}>
        <Download className="h-4 w-4" aria-hidden="true" />
        {download.isPending ? "Preparing" : label}
      </Button>
      <PortalError error={download.error} />
    </div>
  );
}
