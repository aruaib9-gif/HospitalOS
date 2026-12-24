"use client";

import { useState } from "react";
import { AlertTriangle, Bell } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import Button from "@/components/ui-kit/Button";
import ImagingNav from "@/components/imaging/ImagingNav";
import StudyRow from "@/components/imaging/StudyRow";
import ScheduleDialog from "@/components/imaging/ScheduleDialog";
import PreauthDialog from "@/components/imaging/PreauthDialog";
import ApproveDialog from "@/components/imaging/ApproveDialog";
import { useImagingBoard, useWorkspace } from "@/lib/hospital/queries";


function ImagingBoardPage() {
  const { data, isLoading, error } = useImagingBoard();
  const workspace = useWorkspace();
  const permissions = new Set(workspace.data?.permissions || []);

  const [scheduling, setScheduling] = useState(null);
  const [preauth, setPreauth] = useState(null);
  const [approving, setApproving] = useState(null);

  const queue = data?.queue || [];
  const today = data?.today || [];
  const counts = data?.counts || {};

  const actionFor = (order) => {
    if (order.status === "awaiting_approval" && permissions.has("imaging.approve")) {
      return <Button size="sm" onClick={() => setApproving(order)}>Decide</Button>;
    }
    if (order.status === "awaiting_preauth" && permissions.has("preauth.request")) {
      return <Button size="sm" onClick={() => setPreauth(order)}>Pre-authorise</Button>;
    }
    if (["requested", "protocolled"].includes(order.status) && permissions.has("imaging.schedule")) {
      return <Button size="sm" onClick={() => setScheduling(order)}>Schedule</Button>;
    }
    return null;
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Radiology"
        description="Requests are priced and charged on the server. A study is scheduled only when pre-authorisation and the safety questions allow it."
      />

      <div className="mt-5">
        <ImagingNav counts={{ critical: 0 }} />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        <Stat label="Waiting to schedule" value={counts.unscheduled || 0} />
        <Stat label="Awaiting pre-auth" value={counts.awaitingPreauth || 0} tone={counts.awaitingPreauth ? "warning" : "default"} />
        <Stat label="Held for a radiologist" value={counts.held || 0} tone={counts.held ? "danger" : "default"} />
        <Stat label="On the list today" value={counts.today || 0} />
      </div>

      {(data?.notices || []).length > 0 && (
        <div className="mt-4 space-y-1.5">
          {data.notices.map((notice) => (
            <div
              key={notice.id}
              className="flex items-start gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5"
            >
              {notice.severity === "critical" ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--critical))]" strokeWidth={2} />
              ) : (
                <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />
              )}
              <div>
                <p className="text-[12px] font-medium">{notice.title}</p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">{notice.body}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Requests" meta={`${queue.length}`} bodyClassName="">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
          ) : queue.length === 0 ? (
            <Empty title="Nothing waiting" hint="Imaging requests from consultations arrive here." />
          ) : (
            queue.map((order) => (
              <StudyRow key={order.id} order={order} action={actionFor(order)} />
            ))
          )}
        </Panel>

        <Panel title="Today" meta={`${today.length}`} bodyClassName="">
          {today.length === 0 ? (
            <Empty title="Nothing scheduled today" hint="Studies scheduled for today appear here for arrival and safety checks." />
          ) : (
            today.map((order) => <StudyRow key={order.id} order={order} />)
          )}
        </Panel>
      </div>

      {scheduling && (
        <ScheduleDialog order={scheduling} rooms={data?.rooms || []} onClose={() => setScheduling(null)} />
      )}
      {preauth && <PreauthDialog order={preauth} onClose={() => setPreauth(null)} />}
      {approving && <ApproveDialog order={approving} onClose={() => setApproving(null)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Radiology · HospitalOS</title>
      <ImagingBoardPage />
    </>
  );
}
