"use client";

import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import LeavePanel from "@/components/workforce/LeavePanel";
import SwapPanel from "@/components/workforce/SwapPanel";
import { useMySchedule, useWorkforceRequests } from "@/lib/hospital/workforceQueries";


function RequestsPage() {
  const { data, isLoading, error } = useWorkforceRequests();
  const mine = useMySchedule();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Staff requests"
        title="Leave & shift swaps"
        description="Approved leave blocks rostering. A swap is checked against the licence, unit skill and rest rules at the moment it is approved, and the reason is shown if it fails."
      />
      <ErrorNote error={error} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Leave" meta={`${data?.pendingLeave || 0} pending`}>
          {isLoading ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">Loading…</p>
          ) : (
            <LeavePanel
              rows={data?.leave || []}
              canApprove={!!data?.canApproveLeave}
              myStaffId={data?.myStaffId}
            />
          )}
        </Panel>

        <Panel title="Shift swaps" meta={`${data?.pendingSwaps || 0} pending`}>
          {isLoading ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">Loading…</p>
          ) : (
            <SwapPanel
              rows={data?.swaps || []}
              myAssignments={mine.data?.assignments || []}
              canApprove={!!data?.canApproveSwaps}
              myStaffId={data?.myStaffId}
            />
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Leave & swaps — HospitalOS</title>
      <RequestsPage />
    </>
  );
}
