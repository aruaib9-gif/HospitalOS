"use client";

import { useState } from "react";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Stat from "@/components/ui-kit/Stat";
import FlowHeatmap from "@/components/flow/FlowHeatmap";
import FlowTrend from "@/components/flow/FlowTrend";
import PointReport from "@/components/flow/PointReport";
import { useFlowReport } from "@/lib/hospital/flowQueries";

const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

function ReportPage() {
  const [date, setDate] = useState(todayKey);
  const { data, isLoading, error } = useFlowReport(date);
  const t = data?.totals;

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-5 px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        title="Patient flow"
        description="Load, waits and how accurate the estimates were. Counts and times only."
        actions={<input type="date" value={date} max={todayKey()} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12.5px]" aria-label="Report date" />}
      />
      <ErrorNote error={error} />
      {isLoading && <div className="h-48 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Visits" value={t.visits} hint={`${t.active} in the building, ${t.completed} completed`} />
            <Stat label="Median wait" value={t.wait_median === null ? "–" : `${t.wait_median} min`} hint="From ready to first call" />
            <Stat label="Estimate accuracy" value={t.accuracy === null ? "–" : `${t.accuracy}%`} hint="Waits inside the range first shown" />
            <Stat label="Left unseen" value={t.left} hint={`${t.no_shows} no-shows`} tone={t.left ? "warning" : "default"} />
          </div>
          <PointReport points={data.points} isToday={data.is_today} />
          <FlowHeatmap rows={data.heat} />
          <FlowTrend rows={data.trend} />
        </>
      )}
    </div>
  );
}

export default ReportPage;
