"use client";

import Link from "next/link";
import { AlertTriangle, CalendarClock, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Stat from "@/components/ui-kit/Stat";
import Empty from "@/components/ui-kit/Empty";
import StatusPill from "@/components/ui-kit/StatusPill";
import OnNowBoard from "@/components/workforce/OnNowBoard";
import { useWorkspace } from "@/lib/hospital/queries";
import {
  useCredentialingDashboard,
  useMySchedule,
  useWhoIsOnNow,
} from "@/lib/hospital/workforceQueries";


function WorkforceOverview() {
  const { data: workspace } = useWorkspace();
  const permissions = workspace?.permissions || [];
  const canSeeCredentials = permissions.includes("workforce.view");
  const onNow = useWhoIsOnNow();
  const mine = useMySchedule();
  const credentials = useCredentialingDashboard(canSeeCredentials);

  const alerts = (credentials.data?.rows || []).filter((r) => r.alert).slice(0, 6);
  const counts = credentials.data?.counts;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Staff"
        title="Workforce"
        description="Who is on duty now, what is coming up for you, and whose licence needs attention before it stops them working."
      />

      {canSeeCredentials && counts && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Expiring soon" value={counts.expiring} tone={counts.expiring ? "warning" : "default"} hint="Within the alert window" />
          <Stat label="Expired" value={counts.expired} tone={counts.expired ? "danger" : "default"} hint="Cannot sign clinical work" />
          <Stat label="Unverified" value={counts.unverified} hint="Awaiting a credentialing check" />
          <Stat label="No licence on file" value={counts.missing} hint="Cannot be rostered" />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <Panel title="Who is on now" meta="live" bodyClassName="">
          <OnNowBoard data={onNow.data} isLoading={onNow.isLoading} />
        </Panel>

        <div className="space-y-5">
          <Panel title="My next shifts" action={<Link href="/workforce/requests" className="text-[11.5px] font-medium text-primary hover:underline">Requests</Link>}>
            {(mine.data?.upcoming || []).length === 0 ? (
              <Empty icon={CalendarClock} title="No published shifts yet" hint="Once your unit's roster is published it appears here." />
            ) : (
              <ul className="divide-y divide-border">
                {mine.data.upcoming.slice(0, 6).map((shift) => (
                  <li key={shift.id} className="flex items-center gap-3 px-5 py-2.5">
                    <span className="w-[86px] font-mono text-[11px] text-muted-foreground">{shift.date}</span>
                    <StatusPill tone={shift.kind === "night" ? "primary" : shift.kind === "call" ? "info" : "success"}>
                      {shift.shift_code}
                    </StatusPill>
                    <span className="text-[12px]">{shift.shift_name}</span>
                    <span className="ml-auto text-[11px] text-muted-foreground">{shift.unit_name}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {canSeeCredentials && (
            <Panel
              title="Licences needing attention"
              action={
                <Link href="/workforce/credentials" className="text-[11.5px] font-medium text-primary hover:underline">
                  All credentials
                </Link>
              }
            >
              {alerts.length === 0 ? (
                <Empty icon={ShieldCheck} title="Every licence is current" hint="Nothing expires inside the alert window." />
              ) : (
                <ul className="divide-y divide-border">
                  {alerts.map((row) => (
                    <li key={row.id} className="flex items-center gap-3 px-5 py-2.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--warning))]" />
                      <Link
                        href={`/workforce/credentials/${row.id}`}
                        className="text-[12px] font-medium hover:text-primary hover:underline"
                      >
                        {row.full_name}
                      </Link>
                      <span className="text-[11px] text-muted-foreground">{row.body_code}</span>
                      <StatusPill tone={row.tone} className="ml-auto">{row.state_label}</StatusPill>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Workforce — HospitalOS</title>
      <WorkforceOverview />
    </>
  );
}
