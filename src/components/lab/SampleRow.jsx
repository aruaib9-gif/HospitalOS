import Button from "@/components/ui-kit/Button";
import { formatTime } from "@/lib/hospital/format";

export default function SampleRow({ sample, onReceive }) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[12px] text-foreground tnum">{sample.barcode}</p>
        <p className="text-[11px] text-muted-foreground">
          {sample.patient_name} · {sample.mrn} · {sample.container || sample.specimen}
        </p>
      </div>
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        {sample.collected_by_name} · {formatTime(sample.collected_at)}
      </p>
      <Button size="sm" variant="outline" onClick={() => onReceive(sample)}>
        Receive
      </Button>
    </li>
  );
}