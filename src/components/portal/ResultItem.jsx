import ScanReport from "@/components/portal/ScanReport";
import TrendChart from "@/components/portal/TrendChart";
import { formatDateTime } from "@/lib/hospital/format";
import { longDay } from "@/lib/portal/dates";
import { cn } from "@/lib/utils";

const TONE = { normal: "text-[hsl(var(--success))]", low: "text-[hsl(var(--warning))]", high: "text-[hsl(var(--warning))]", critical_low: "text-[hsl(var(--critical))]", critical_high: "text-[hsl(var(--critical))]" };

export default function ResultItem({ result, person }) {
  if (result.locked) return <p className="text-[16px] font-medium">Private result</p>;
  const lab = result.source === "lab";
  const direction = result.flag.endsWith?.("high") ? "high" : result.flag.endsWith?.("low") ? "low" : "";
  return (
    <details>
      <summary className="min-h-11 cursor-pointer">
        <span className="text-[17px] font-medium">{result.name}</span>
        {lab && (
          <span className="block text-[16px]">
            <span className="font-semibold tnum">
              {result.value} {result.unit}
            </span>
            {result.words && <span className={cn("ml-3 font-medium", TONE[result.flag])}>{result.words}</span>}
          </span>
        )}
        <span className="block text-[14px] text-muted-foreground">{formatDateTime(result.at)}</span>
        {result.corrected_on && <span className="block text-[15px] font-medium">Corrected on {longDay(result.corrected_on)}</span>}
      </summary>
      <div className="mt-3 border-t border-border pt-3 text-[15px]">
        {lab && result.range && <p>Normal range for you: {result.range}</p>}
        {result.about && (
          <p className="mt-2">
            {result.about.what} {direction && result.about[direction]}
          </p>
        )}
        {result.note && (
          <div className="mt-3 rounded-lg bg-muted px-3 py-2">
            <p className="font-medium">From {result.by}</p>
            <p className="whitespace-pre-wrap">{result.note}</p>
          </div>
        )}
        {!lab && <ScanReport result={result} person={person} />}
        {result.trend?.length > 1 && <TrendChart points={result.trend} unit={result.unit} />}
      </div>
    </details>
  );
}
