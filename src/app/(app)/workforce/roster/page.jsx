"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarRange, Plus } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import NewRosterDialog from "@/components/workforce/NewRosterDialog";
import { useRosterBoard } from "@/lib/hospital/workforceQueries";


const STATUS_TONE = { draft: "warning", published: "success", amended: "info", closed: "neutral" };

function RosterListPage() {
  const { data, isLoading, error } = useRosterBoard();
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Rostering"
        title="Department rosters"
        description="Draft, check against the licence and fatigue rules, then publish. Clinic sessions can only be booked during published shifts."
        actions={
          data?.canEdit ? (
            <Button onClick={() => setCreating(true)} disabled={!data?.units?.length}>
              <Plus className="h-3.5 w-3.5" /> New roster
            </Button>
          ) : null
        }
      />

      <ErrorNote error={error} />

      {data && !data.canEdit && (
        <p className="text-[12px] text-muted-foreground">
          To build a roster you need the Medical director or Head of nursing role, or to be set as head of a department in Workforce setup. Publishing needs one of those two roles.
        </p>
      )}

      {data && (!data.units.length || !data.templates.length || !data.requirements.length) && (
        <div className="rounded-xl border border-[hsl(var(--warning))]/30 bg-[hsl(var(--warning))]/[0.06] px-4 py-3">
          <p className="text-[12px] leading-relaxed text-foreground">
            {data.units.length ? "Set up each department's shift templates and minimum staffing first. The roster is checked against them." : "Add your departments first, then their shift templates."}
          </p>
          <Link href="/workforce/settings" className="mt-1 inline-block text-[11.5px] font-medium text-primary hover:underline">
            Open workforce setup
          </Link>
        </div>
      )}

      <Panel title="Rosters" meta={`${data?.rosters?.length || 0}`}>
        {isLoading ? (
          <p className="px-5 py-8 text-center text-[12px] text-muted-foreground">Loading rosters…</p>
        ) : !data?.rosters?.length ? (
          <Empty icon={CalendarRange} title="No roster yet" hint="Create a four-week draft for a department, let auto-suggest fill it, then check the gaps." />
        ) : (
          <ul className="divide-y divide-border">
            {data.rosters.map((roster) => (
              <li key={roster.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <Link
                  href={`/workforce/roster/${roster.id}`}
                  className="text-[12.5px] font-medium hover:text-primary hover:underline"
                >
                  {roster.unit_name}
                </Link>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {roster.period_start} → {roster.period_end}
                </span>
                <StatusPill tone={STATUS_TONE[roster.status] || "neutral"}>{roster.status}</StatusPill>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">v{roster.version}</span>
                {roster.gap_count > 0 && <StatusPill tone="danger">{roster.gap_count} gap(s)</StatusPill>}
                <span className="ml-auto text-[11px] text-muted-foreground">
                  {roster.assignment_count || 0} shifts
                  {roster.published_by_name ? ` · published by ${roster.published_by_name}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {creating && <NewRosterDialog units={data.units.filter((u) => u.can_edit)} onClose={() => setCreating(false)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Rosters — HospitalOS</title>
      <RosterListPage />
    </>
  );
}
