"use client";

import { Siren } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import LabNav from "@/components/lab/LabNav";
import AlertRow from "@/components/lab/AlertRow";
import { useLabAlerts } from "@/lib/hospital/queries";


function AlertsPage() {
  const { data, isLoading, error } = useLabAlerts();
  const alerts = data?.alerts || [];
  const escalated = alerts.filter((a) => a.status === "escalated");

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Critical results"
        description="A released critical value is addressed to the ordering clinician. Nothing but a “result ready” notice ever leaves the system — the value is read in the record."
      />

      <div className="mt-5">
        <LabNav alerts={data?.open_count || 0} />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Open" value={data?.open_count || 0} tone={data?.open_count ? "danger" : "default"} />
        <Stat label="Addressed to you" value={data?.mine_count || 0} />
        <Stat label="Escalated" value={escalated.length} tone={escalated.length ? "warning" : "default"} />
      </div>

      <div className="mt-4">
        <Panel title="Awaiting acknowledgement" meta={`${alerts.length}`}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : alerts.length === 0 ? (
            <Empty
              title="No open critical results"
              hint="Acknowledgements are recorded with the alert and audited."
              icon={Siren}
            />
          ) : (
            <ul className="divide-y divide-border">
              {alerts.map((alert) => (
                <AlertRow key={alert.id} alert={alert} />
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
      <title>Critical results · HospitalOS</title>
      <AlertsPage />
    </>
  );
}
