"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { refreshSetup } from "@/lib/hospital/refresh";
import { ArrowLeft, Lock, Sparkles } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import RosterGrid from "@/components/workforce/RosterGrid";
import AssignDialog from "@/components/workforce/AssignDialog";
import { autoSuggestRoster, closeRoster, publishRoster } from "@/lib/hospital/roster";
import { useRoster } from "@/lib/hospital/workforceQueries";


function RosterPage() {
  const { rosterId } = useParams();
  const { data, isLoading, error } = useRoster(rosterId);
  const queryClient = useQueryClient();
  const suggest = useAction(autoSuggestRoster);
  const publish = useAction(publishRoster);
  const close = useAction(closeRoster);
  const [dialog, setDialog] = useState(null);
  const [overrideReason, setOverrideReason] = useState("");

  const refresh = () => refreshSetup(queryClient);

  const suggestMutation = useMutation({
    mutationFn: () => suggest({ data: { rosterId } }),
    onSuccess: (result) => {
      refresh();
      toast.success(`Drafted ${result.created} shift(s)${result.gaps ? `, ${result.gaps} gap(s) left` : ""}`);
    },
  });

  const publishMutation = useMutation({
    mutationFn: () => publish({ data: { rosterId, overrideReason: overrideReason || undefined } }),
    onSuccess: (result) => {
      refresh();
      toast.success(`Published v${result.version}`);
      setOverrideReason("");
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => close({ data: { rosterId } }),
    onSuccess: () => {
      refresh();
      toast.success("Roster closed");
    },
  });

  if (isLoading) return <p className="py-10 text-center text-[12px] text-muted-foreground">Loading roster…</p>;
  if (error || !data) {
    return (
      <div className="space-y-3">
        <ErrorNote error={error || new Error("That roster is not available.")} />
        <Link href="/workforce/roster" className="text-[12px] font-medium text-primary hover:underline">Back to rosters</Link>
      </div>
    );
  }

  const { roster, unit, dates, assignments, templates, staff, gaps, permissions } = data;
  const editable = permissions.canEdit && roster.status !== "closed";
  const gapDays = [...new Set(gaps.map((g) => g.date))];

  return (
    <div className="space-y-5">
      <Link href="/workforce/roster" className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> All rosters
      </Link>

      <PageHeader
        eyebrow={`${unit.name} · ${roster.period_start} → ${roster.period_end}`}
        title={`Roster v${roster.version}`}
        description={`${assignments.length} shifts · ${gaps.length} staffing gap(s). ${roster.status === "published" || roster.status === "amended" ? "Staff can see this roster now." : "Draft only — staff cannot see it until it is published."}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={roster.status === "published" ? "success" : roster.status === "draft" ? "warning" : "info"}>
              {roster.status}
            </StatusPill>
            {editable && (
              <>
                <Button variant="outline" onClick={() => setDialog({})}>
                  Add shift
                </Button>
                <Button variant="outline" onClick={() => suggestMutation.mutate()} disabled={suggestMutation.isPending}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {suggestMutation.isPending ? "Drafting…" : "Auto-suggest"}
                </Button>
              </>
            )}
            {permissions.canPublish && roster.status !== "closed" && (
              <Button onClick={() => publishMutation.mutate()} disabled={publishMutation.isPending}>
                {publishMutation.isPending ? "Publishing…" : roster.status === "draft" ? "Publish" : "Republish"}
              </Button>
            )}
            {permissions.canPublish && roster.status !== "closed" && (
              <Button variant="ghost" onClick={() => closeMutation.mutate()} disabled={closeMutation.isPending}>
                <Lock className="h-3.5 w-3.5" /> Close
              </Button>
            )}
          </div>
        }
      />

      <ErrorNote error={suggestMutation.error || publishMutation.error || closeMutation.error} />

      {gaps.length > 0 && (
        <div className="rounded-xl border border-[hsl(var(--critical))]/30 bg-[hsl(var(--critical))]/[0.05] p-4">
          <p className="text-[12.5px] font-medium text-[hsl(var(--critical))]">
            {gaps.length} staffing gap(s) across {gapDays.length} day(s) — the roster cannot publish until they are filled.
          </p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {gaps.slice(0, 12).map((gap, index) => (
              <li key={`${gap.date}-${gap.shift_template_id}-${index}`} className="font-mono text-[11px] text-muted-foreground">
                {gap.date} · {gap.detail}
              </li>
            ))}
          </ul>
          {gaps.length > 12 && (
            <p className="mt-1 text-[11px] text-muted-foreground">…and {gaps.length - 12} more.</p>
          )}
          {permissions.canOverride && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <input
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Medical director's reason for publishing with gaps"
                maxLength={300}
                className="min-w-[280px] flex-1 rounded-lg border border-input bg-card px-3 py-2 text-[12px]"
              />
              <span className="text-[11px] text-muted-foreground">Required to publish with gaps.</span>
            </div>
          )}
        </div>
      )}

      <Panel title="Roster grid" meta={`${dates.length} days`} bodyClassName="p-0">
        <RosterGrid
          dates={dates}
          staff={staff}
          assignments={assignments}
          editable={editable}
          onCellClick={(person, date) => setDialog({ staffId: person.id, date })}
          onOpen={(assignment) => setDialog({ assignment })}
        />
      </Panel>

      {dialog && (
        <AssignDialog
          roster={roster}
          staff={staff}
          templates={templates}
          assignment={dialog.assignment}
          initial={dialog}
          canOverride={permissions.canOverride}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Roster — HospitalOS</title>
      <RosterPage />
    </>
  );
}
