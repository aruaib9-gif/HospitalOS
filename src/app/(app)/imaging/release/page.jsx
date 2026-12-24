"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { decideImageRelease } from "@/lib/hospital/imagingReporting";
import { useReleaseRequests } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import ImagingNav from "@/components/imaging/ImagingNav";


const TONE = { pending: "warning", approved: "info", issued: "success", declined: "danger" };

function ReleasePage() {
  const { data, isLoading, error } = useReleaseRequests();
  const queryClient = useQueryClient();
  const decide = useAction(decideImageRelease);
  const [links, setLinks] = useState({});

  const mutation = useMutation({
    mutationFn: ({ requestId, decision }) => decide({ data: { requestId, decision } }),
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });
      if (result.link) setLinks((prev) => ({ ...prev, [variables.requestId]: result.link }));
      toast.success(variables.decision === "approved" ? "Released" : "Declined");
    },
  });

  const rows = data?.rows || [];
  const pending = rows.filter((r) => r.status === "pending");

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Image release"
        description="Images leave the facility only after an identity check. A secure link is a time-limited viewer grant, never a permanent URL."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-4">
        <Panel title="Requests" meta={`${pending.length} pending`} bodyClassName="">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
          ) : rows.length === 0 ? (
            <Empty title="No release requests" hint="Requests are raised from a study page, with the identification presented." />
          ) : (
            rows.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium">
                      {request.recipient_name}
                      {request.recipient_facility ? ` · ${request.recipient_facility}` : ""}
                    </p>
                    <StatusPill tone={TONE[request.status] || "neutral"}>{request.status}</StatusPill>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      {request.method.replace(/_/g, " ")}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                    {request.patient_name} · {request.mrn} · {request.procedure_name} ·{" "}
                    {request.accession_number}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    {request.reason} · identity: {request.identity_document || "checked"} ·{" "}
                    {formatDateTime(request.requested_at)} by {request.requested_by_name}
                  </p>
                  {links[request.id] && (
                    <p className="mt-1 break-all font-mono text-[10.5px] text-[hsl(var(--info))]">
                      {links[request.id]}
                    </p>
                  )}
                </div>
                {request.status === "pending" && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => mutation.mutate({ requestId: request.id, decision: "approved" })}
                      disabled={mutation.isPending}
                    >
                      Release
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => mutation.mutate({ requestId: request.id, decision: "declined" })}
                      disabled={mutation.isPending}
                    >
                      Decline
                    </Button>
                  </div>
                )}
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
      <title>Image release · HospitalOS</title>
      <ReleasePage />
    </>
  );
}
