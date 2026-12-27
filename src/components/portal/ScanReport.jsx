import PortalError from "@/components/portal/PortalError";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { getResultImages } from "@/lib/portal/portalResults";
import { usePortalAction } from "@/lib/portal/usePortal";

const Part = ({ title, children }) =>
  children ? (
    <div>
      <p className="text-[15px] font-medium">{title}</p>
      <p className="whitespace-pre-wrap text-[15px]">{children}</p>
    </div>
  ) : null;

export default function ScanReport({ result, person }) {
  const images = usePortalAction(getResultImages);
  return (
    <div className="mt-3 space-y-3">
      <Part title="In plain words">{result.summary}</Part>
      <Part title="What the radiologist saw">{result.report.findings}</Part>
      <Part title="Their conclusion">{result.report.impression}</Part>
      <Part title="What they suggest">{result.report.recommendation}</Part>
      {result.addenda.map((a) => (
        <Part key={a.id} title={`Added on ${formatDateTime(a.at)}`}>
          {a.body}
        </Part>
      ))}
      {result.report.by && <p className="text-[14px] text-muted-foreground">Reported by {result.report.by}</p>}
      {result.images && (
        <Button variant="outline" className="h-12 px-4 text-[16px]" disabled={images.isPending} onClick={() => images.mutate({ patientId: person.id, resultId: result.id })}>
          See the pictures
        </Button>
      )}
      <PortalError error={images.error} />
      {images.data?.urls.length === 0 && <p className="text-[15px] text-muted-foreground">There are no pictures to show here.</p>}
      {images.data?.urls.map((url, i) => (
        <img key={url} src={url} alt={`${result.name}, picture ${i + 1}`} className="w-full rounded-lg" />
      ))}
    </div>
  );
}
