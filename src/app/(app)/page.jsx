"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import KpiStrip from "@/components/board/KpiStrip";
import QueueList from "@/components/board/QueueList";
import AttentionPanel from "@/components/board/AttentionPanel";
import ActivityFeed from "@/components/board/ActivityFeed";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { useBoard, useWorkspace } from "@/lib/hospital/queries";
import AdminLanding from "@/components/shell/AdminLanding";


// An administrative identity has no clinical permission, so it gets a landing
// instead of a board it is not allowed to read.
function HomeGate() {
  const { data: workspace } = useWorkspace();
  if (!workspace) {
    return <div className="px-5 py-10 text-[12.5px] text-muted-foreground">Loading workspace…</div>;
  }
  if (!(workspace.permissions || []).includes("patient.read")) {
    return <AdminLanding workspace={workspace} />;
  }
  return <OutpatientBoard />;
}

function useLocalNow() {
  const [now, setNow] = useState(null);
  useEffect(() => setNow(new Date()), []);
  return now;
}

function OutpatientBoard() {
  const now = useLocalNow();
  const { data, isLoading, error } = useBoard();

  const stamp = now
    ? now.toLocaleString("en-GB", {
        timeZone: "Africa/Lagos",
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  const counts = data?.counts || {
    waiting: 0,
    inConsultation: 0,
    resultsPending: 0,
    pharmacyQueue: 0,
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {data?.header?.facility || "Facility"} · Outpatient department
          </p>
          <h1 className="mt-2 font-heading text-[26px] font-semibold leading-none tracking-[-0.025em] sm:text-[32px]">
            Outpatient board
          </h1>
          <p className="mt-2 text-[12.5px] text-muted-foreground tnum">{stamp} WAT</p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-dashed border-border px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            Synthetic data
          </span>
          <Link
            href="/patients"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.25} />
            Register patient
          </Link>
        </div>
      </header>

      {error && (
        <div className="mt-5">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6">
        <KpiStrip counts={counts} footer={`Median wait · ${data?.medianWait || "—"}`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <Panel
          title="Consultation queue"
          meta={isLoading ? "loading" : `${data?.queue?.length || 0} open`}
          action={
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              Triage first
            </span>
          }
        >
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : data?.caps?.opd ? (
            <QueueList rows={data?.queue || []} />
          ) : (
            <Empty
              title="The outpatient board is not part of your role"
              hint="Use the laboratory, pharmacy or audit sections from the navigation."
            />
          )}
        </Panel>

        <div className="flex flex-col gap-4">
          <AttentionPanel items={data?.attention || []} />
          {data?.caps?.audit && <ActivityFeed items={data?.activity || []} />}
        </div>
      </div>

      <p className="mt-6 font-mono text-[10px] uppercase leading-relaxed tracking-[0.14em] text-muted-foreground/70">
        Synthetic data only · every view and change is written to the audit trail
      </p>
    </div>
  );
}

export default HomeGate;
