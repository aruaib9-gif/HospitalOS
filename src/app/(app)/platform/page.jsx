"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import { usePlatformDashboard } from "@/lib/hospital/queries";
import PlatformKpis from "@/components/platform/PlatformKpis";
import AttentionQueue from "@/components/platform/AttentionQueue";
import OperatorActivity from "@/components/platform/OperatorActivity";
import NewTenantDialog from "@/components/platform/NewTenantDialog";


function PlatformOverview() {
  const [open, setOpen] = useState(false);
  const { data, isLoading, error } = usePlatformDashboard();

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Operator console"
        title="Overview"
        description="Facilities, subscriptions and the work waiting on you. This console holds no patient data and no clinical permission."
        actions={<Button onClick={() => setOpen(true)}>Register facility</Button>}
      />

      {isLoading ? (
        <p className="text-[12.5px] text-muted-foreground">Loading the platform view…</p>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <>
          <PlatformKpis counts={data?.counts} money={data?.money} />

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel
              title="Needs attention"
              meta={data?.attention?.length ? `${data.attention.length} open` : undefined}
              bodyClassName=""
            >
              <AttentionQueue items={data?.attention || []} />
            </Panel>

            <Panel title="Operator activity" bodyClassName="">
              <OperatorActivity items={data?.activity || []} />
            </Panel>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[12px]">
            <Link href="/platform/facilities" className="font-medium text-primary hover:underline">
              Facility register
            </Link>
            <Link href="/platform/plans" className="font-medium text-primary hover:underline">
              Plans & pricing
            </Link>
            <Link href="/platform/settings" className="font-medium text-primary hover:underline">
              Platform settings
            </Link>
          </div>
        </>
      )}

      <NewTenantDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Operator overview · HospitalOS</title>
      <PlatformOverview />
    </>
  );
}
