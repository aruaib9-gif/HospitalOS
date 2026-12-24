"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import { cn } from "@/lib/utils";
import ImagingNav from "@/components/imaging/ImagingNav";
import StudyRow from "@/components/imaging/StudyRow";
import { useReportingWorklist } from "@/lib/hospital/queries";
import { MODALITY_META, modalityLabel } from "@/lib/hospital/imagingReference";


function ReportingPage() {
  const { data, isLoading, error } = useReportingWorklist();
  const [modality, setModality] = useState("all");

  const items = data?.items || [];
  const filtered = modality === "all" ? items : items.filter((o) => o.modality === modality);
  const overdue = filtered.filter((o) => o.overdue);

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Reporting"
        description="Studies with images, by modality and turnaround target. Priors open beside the current study."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Awaiting a report" value={items.filter((o) => !["final", "released"].includes(o.status)).length} />
        <Stat label="Past the target" value={overdue.length} tone={overdue.length ? "danger" : "default"} />
        <Stat label="Signed, not released" value={items.filter((o) => o.status === "final").length} />
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setModality("all")}
          className={cn(
            "rounded-full border border-border px-2.5 py-1 text-[11px]",
            modality === "all" ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
          )}
        >
          All
        </button>
        {Object.keys(MODALITY_META).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setModality(key)}
            className={cn(
              "rounded-full border border-border px-2.5 py-1 text-[11px]",
              modality === key ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
          >
            {modalityLabel(key)}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <Panel title="Worklist" meta={`${filtered.length}`} bodyClassName="">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
          ) : filtered.length === 0 ? (
            <Empty title="Nothing to report" hint="Studies appear once the images have been acquired." />
          ) : (
            filtered.map((order) => (
              <StudyRow
                key={order.id}
                order={order}
                meta={
                  order.overdue ? (
                    <span className="font-medium text-[hsl(var(--critical))]">
                      past target
                    </span>
                  ) : order.due_in_hours != null ? (
                    <span className="text-[10.5px] text-muted-foreground">
                      due in {order.due_in_hours}h
                    </span>
                  ) : null
                }
                action={
                  order.status === "final" ? (
                    <Link
                      href={`/imaging/studies/${order.id}`}
                      className="rounded-lg bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground"
                    >
                      Release
                    </Link>
                  ) : (
                    <Link
                      href={`/imaging/studies/${order.id}`}
                      className="rounded-lg bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground"
                    >
                      Report
                    </Link>
                  )
                }
              />
            ))
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Imaging reporting · HospitalOS</title>
      <ReportingPage />
    </>
  );
}
