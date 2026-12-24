"use client";

import { useState } from "react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import ClockPanel from "@/components/workforce/ClockPanel";
import AttendanceTable from "@/components/workforce/AttendanceTable";
import OvertimeTable from "@/components/workforce/OvertimeTable";
import { useWorkspace } from "@/lib/hospital/queries";
import {
  useAttendanceBoard,
  useMySchedule,
  useOvertimeReport,
} from "@/lib/hospital/workforceQueries";


const monthStart = () => {
  const now = new Date();
  return `${now.toISOString().slice(0, 7)}-01`;
};

function AttendancePage() {
  const { data: workspace } = useWorkspace();
  const canManage = (workspace?.permissions || []).includes("attendance.manage");
  const schedule = useMySchedule();
  const today = schedule.data?.today || "";
  const [date, setDate] = useState("");
  const [range, setRange] = useState({ from: monthStart(), to: "" });

  const board = useAttendanceBoard(date || today, canManage && !!today);
  const overtime = useOvertimeReport(
    { from: range.from, to: range.to || undefined },
    canManage && !!range.from,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Time & attendance"
        title="Clock in, coverage and overtime"
        description="Clock in at the ward with the code on the poster — no continuous location tracking. Late and no-show are measured against the published shift."
      />

      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <Panel title="My clock">
          {schedule.isLoading ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">Loading…</p>
          ) : (
            <ClockPanel schedule={schedule.data} />
          )}
        </Panel>

        {canManage && (
          <div className="space-y-5">
            <Panel
              title="Ward attendance"
              meta={board.data?.date || ""}
              action={
                <input
                  type="date"
                  value={date || today}
                  onChange={(e) => setDate(e.target.value)}
                  className="rounded-lg border border-input bg-card px-2 py-1 text-[11.5px]"
                />
              }
            >
              <div className="grid grid-cols-2 gap-3 border-b border-border p-4 sm:grid-cols-4">
                <Stat label="Scheduled" value={board.data?.counts.scheduled ?? "—"} />
                <Stat label="Present" value={board.data?.counts.present ?? "—"} tone="success" />
                <Stat label="Late" value={board.data?.counts.late ?? "—"} tone="warning" />
                <Stat label="No-show" value={board.data?.counts.noShow ?? "—"} tone="danger" />
              </div>
              <ErrorNote error={board.error} />
              <AttendanceTable rows={board.data?.rows || []} />
            </Panel>

            <Panel
              title="Overtime & locum report"
              meta="payroll export"
              action={
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={range.from}
                    onChange={(e) => setRange((prev) => ({ ...prev, from: e.target.value }))}
                    className="rounded-lg border border-input bg-card px-2 py-1 text-[11.5px]"
                  />
                  <input
                    type="date"
                    value={range.to || today}
                    onChange={(e) => setRange((prev) => ({ ...prev, to: e.target.value }))}
                    className="rounded-lg border border-input bg-card px-2 py-1 text-[11.5px]"
                  />
                </div>
              }
            >
              <ErrorNote error={overtime.error} />
              <OvertimeTable report={overtime.data} from={range.from} to={range.to || today} />
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Attendance — HospitalOS</title>
      <AttendancePage />
    </>
  );
}
