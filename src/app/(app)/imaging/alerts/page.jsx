"use client";

import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { acknowledgeCriticalFinding } from "@/lib/hospital/imagingReporting";
import { useCriticalFindings } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import ImagingNav from "@/components/imaging/ImagingNav";


const TONE = { open: "danger", escalated: "danger", acknowledged: "success", closed: "neutral" };

function AlertsPage() {
  const { data, isLoading, error } = useCriticalFindings();
  const queryClient = useQueryClient();
  const acknowledge = useAction(acknowledgeCriticalFinding);

  const mutation = useMutation({
    mutationFn: (findingId) => acknowledge({ data: { findingId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      toast.success("Acknowledged");
    },
  });

  const open = data?.open || [];
  const done = data?.acknowledged || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Critical findings"
        description="A critical finding must be acknowledged by the requesting clinician. Past the window it escalates automatically, and every step is audited."
      />

      <div className="mt-5">
        <ImagingNav counts={{ critical: open.length }} />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Stat label="Awaiting acknowledgement" value={open.length} tone={open.length ? "danger" : "default"} />
        <Stat label="Acknowledged" value={done.length} />
      </div>

      <div className="mt-4 space-y-4">
        <Panel title="Open" meta={`${open.length}`} bodyClassName="">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
          ) : open.length === 0 ? (
            <Empty title="Nothing outstanding" hint="Critical findings raised by a radiologist appear here until they are acknowledged." />
          ) : (
            open.map((finding) => (
              <div key={finding.id} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium">{finding.category}</p>
                    <StatusPill tone={TONE[finding.status] || "neutral"}>{finding.status}</StatusPill>
                    {finding.escalation_level > 0 && (
                      <StatusPill tone="danger">escalated ×{finding.escalation_level}</StatusPill>
                    )}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                    {finding.patient_name} · {finding.mrn} · {finding.procedure_name} ·{" "}
                    {finding.accession_number}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    Notified {finding.notified_to_name} at {formatDateTime(finding.notified_at)}
                    {finding.acknowledge_due_at ? ` · due ${formatDateTime(finding.acknowledge_due_at)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => mutation.mutate(finding.id)} disabled={mutation.isPending}>
                    Acknowledge
                  </Button>
                  <Link
                    href={`/imaging/studies/${finding.order_id}`}
                    className="rounded-lg border border-border px-2.5 py-1 text-[11.5px] hover:bg-muted"
                  >
                    Open study
                  </Link>
                </div>
              </div>
            ))
          )}
        </Panel>

        <Panel title="Acknowledged" meta={`${done.length}`} bodyClassName="">
          {done.length === 0 ? (
            <Empty title="None yet" />
          ) : (
            done.map((finding) => (
              <div key={finding.id} className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-2.5 last:border-b-0">
                <span className="min-w-0 flex-1 text-[12px]">
                  {finding.category} · {finding.patient_name}
                </span>
                <span className="text-[10.5px] text-muted-foreground">
                  {finding.acknowledged_by_name} · {formatDateTime(finding.acknowledged_at)}
                </span>
              </div>
            ))
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Critical imaging findings · HospitalOS</title>
      <AlertsPage />
    </>
  );
}
