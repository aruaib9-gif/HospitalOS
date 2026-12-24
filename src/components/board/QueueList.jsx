import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatTime } from "@/lib/hospital/format";
import { StatusPill, TriageDot } from "@/components/board/Pills";

export default function QueueList({ rows }) {
  if (!rows.length) {
    return (
      <p className="px-5 py-10 text-center text-[12.5px] text-muted-foreground">
        No patients in the outpatient queue.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={`/encounters/${row.id}`}
            className="group flex items-start gap-4 px-5 py-4 transition-colors hover:bg-muted/60"
          >
            <div className="w-11 shrink-0 pt-0.5">
              <p className="font-mono text-[11px] text-muted-foreground tnum">
                {formatTime(row.time)}
              </p>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <TriageDot level={row.triage} />
                <span className="text-[14px] font-medium leading-tight text-foreground">
                  {row.name}
                </span>
                <span className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  {row.mrn}
                </span>
                {row.age !== null && row.age !== undefined && (
                  <span className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                    {row.age}{row.sex ? row.sex[0].toUpperCase() : ""}
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-[12.5px] text-muted-foreground">{row.complaint}</p>
              <p className="mt-1.5 text-[11.5px] text-muted-foreground/80">{row.clinician}</p>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <StatusPill status={row.status} />
              <span className="font-mono text-[10.5px] text-muted-foreground tnum">{row.wait}</span>
            </div>

            <ChevronRight
              className="mt-1 h-4 w-4 shrink-0 text-border transition-colors group-hover:text-muted-foreground"
              strokeWidth={1.75}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}