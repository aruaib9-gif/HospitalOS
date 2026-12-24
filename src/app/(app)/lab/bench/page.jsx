"use client";

import { useState } from "react";
import { Microscope } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import LabNav from "@/components/lab/LabNav";
import BenchRow from "@/components/lab/BenchRow";
import { LAB_SECTIONS } from "@/lib/hospital/labReference";
import { useLabAlerts, useLabBench } from "@/lib/hospital/queries";


const SECTIONS = [{ key: "", label: "All sections" }, ...LAB_SECTIONS];

function BenchPage() {
  const [section, setSection] = useState("");
  const { data, isLoading, error } = useLabBench(section);
  const alerts = useLabAlerts();
  const orders = data?.orders || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Bench worklist"
        description="The reference range shown is the one that applies to this patient's sex and age. The flag is computed on save, never chosen."
      />

      <div className="mt-5">
        <LabNav alerts={alerts.data?.open_count || 0} />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-1">
        {SECTIONS.map((item) => (
          <button
            key={item.key || "all"}
            type="button"
            onClick={() => setSection(item.key)}
            className={
              section === item.key
                ? "rounded-md bg-muted px-2.5 py-1.5 text-[11.5px] font-medium text-foreground"
                : "rounded-md px-2.5 py-1.5 text-[11.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Stat label="On the bench" value={orders.length} />
        <Stat
          label="Past turnaround target"
          value={data?.overdue || 0}
          tone={data?.overdue ? "danger" : "default"}
        />
      </div>

      <div className="mt-4">
        <Panel title="Awaiting result" meta={`${orders.length}`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <Empty
              title="The bench is clear"
              hint="Samples accepted at receipt move here."
              icon={Microscope}
            />
          ) : (
            <ul className="divide-y divide-border">
              {orders.map((order) => (
                <BenchRow key={order.id} order={order} />
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Laboratory bench · HospitalOS</title>
      <BenchPage />
    </>
  );
}
