"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { uploadPrivateFile } from "@/lib/files";
import {
  attachStudyImages,
  markArrived,
  markNotPerformed,
  startStudy,
} from "@/lib/hospital/imaging";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Stat from "@/components/ui-kit/Stat";
import Button from "@/components/ui-kit/Button";
import ImagingNav from "@/components/imaging/ImagingNav";
import StudyRow from "@/components/imaging/StudyRow";
import ChecklistDialog from "@/components/imaging/ChecklistDialog";
import ApproveDialog from "@/components/imaging/ApproveDialog";
import { useImagingWorklist, useWorkspace } from "@/lib/hospital/queries";


function WorklistPage() {
  const { data, isLoading, error } = useImagingWorklist();
  const workspace = useWorkspace();
  const permissions = new Set(workspace.data?.permissions || []);
  const queryClient = useQueryClient();

  const arrived = useAction(markArrived);
  const start = useAction(startStudy);
  const notPerformed = useAction(markNotPerformed);
  const attach = useAction(attachStudyImages);

  const [checklistFor, setChecklistFor] = useState(null);
  const [approveFor, setApproveFor] = useState(null);
  const [uploading, setUploading] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });

  const arriveMutation = useMutation({
    mutationFn: (orderId) => arrived({ data: { orderId } }),
    onSuccess: () => { refresh(); toast.success("Marked arrived"); },
  });

  const startMutation = useMutation({
    mutationFn: (orderId) => start({ data: { orderId } }),
    onSuccess: () => { refresh(); toast.success("Study in progress"); },
  });

  const notPerformedMutation = useMutation({
    mutationFn: ({ orderId, reason, note }) =>
      notPerformed({ data: { orderId, reason, note: note || undefined } }),
    onSuccess: () => { refresh(); toast.success("Recorded as not performed"); },
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ order, files }) => {
      setUploading(order.id);
      const uploaded = [];
      for (const file of files) {
        const { file_uri } = await uploadPrivateFile(file);
        uploaded.push({
          fileUri: file_uri,
          fileName: file.name,
          mime: file.type,
          sizeBytes: file.size,
        });
      }
      return attach({ data: { orderId: order.id, files: uploaded } });
    },
    onSuccess: () => { setUploading(""); refresh(); toast.success("Key images attached to the accession"); },
    onError: () => setUploading(""),
  });

  const items = data?.items || [];
  const waiting = items.filter((o) => o.status === "scheduled" || o.status === "arrived");
  const inProgress = items.filter((o) => o.status === "in_progress");
  const acquired = items.filter((o) => o.status === "acquired");

  function actions(order) {
    const checklist = order.checklist;
    const passed = checklist?.passed;

    if (order.status === "scheduled") {
      return (
        <Button size="sm" onClick={() => arriveMutation.mutate(order.id)} disabled={arriveMutation.isPending}>
          Arrived
        </Button>
      );
    }
    if (order.status === "arrived" && !passed) {
      return (
        <Button size="sm" onClick={() => setChecklistFor(order)}>
          Safety checklist
        </Button>
      );
    }
    if (order.status === "arrived" && passed) {
      return (
        <Button size="sm" onClick={() => startMutation.mutate(order.id)} disabled={startMutation.isPending}>
          Start study
        </Button>
      );
    }
    if (order.status === "in_progress") {
      return (
        <label className="cursor-pointer rounded-lg border border-border px-2.5 py-1 text-[11.5px] hover:bg-muted">
          {uploading === order.id ? "Uploading…" : "Attach images"}
          <input
            type="file"
            multiple
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files || [])].slice(0, 10);
              if (files.length) uploadMutation.mutate({ order, files });
            }}
          />
        </label>
      );
    }
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="Imaging worklist"
        description="Today, by room. The accession number is issued only when the safety checklist passes — it is what the modality and the PACS match on."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Waiting on the list" value={waiting.length} />
        <Stat label="In progress" value={inProgress.length} />
        <Stat label="Images stored" value={acquired.length} hint="Awaiting a report" />
      </div>

      <div className="mt-4 space-y-4">
        <Panel title="Today" meta={`${items.length}`} bodyClassName="">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-b-xl bg-muted/60" />
          ) : items.length === 0 ? (
            <Empty title="Nothing on the list" hint="Scheduled studies for today appear here." />
          ) : (
            items.map((order) => (
              <StudyRow
                key={order.id}
                order={order}
                action={
                  <div className="flex items-center gap-1.5">
                    {actions(order)}
                    {order.status === "arrived" && permissions.has("imaging.perform") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          notPerformedMutation.mutate({
                            orderId: order.id,
                            reason: "patient_unfit",
                            note: "Recorded from the worklist",
                          })
                        }
                      >
                        Not performed
                      </Button>
                    )}
                    {["arrived", "in_progress"].includes(order.status) &&
                      order.checklist &&
                      !order.checklist.passed &&
                      permissions.has("imaging.approve") && (
                        <Button size="sm" variant="outline" onClick={() => setApproveFor(order)}>
                          Decide
                        </Button>
                      )}
                  </div>
                }
                meta={
                  order.checklist?.blocking_reasons?.length ? (
                    <span className="text-[10.5px] text-[hsl(var(--critical))]">
                      {order.checklist.blocking_reasons.length} outstanding
                    </span>
                  ) : order.accession_number ? (
                    <span className="text-[10.5px] text-[hsl(var(--success))]">accession issued</span>
                  ) : null
                }
              />
            ))
          )}
        </Panel>
      </div>

      {checklistFor && (
        <ChecklistDialog
          order={checklistFor}
          checklist={checklistFor.checklist}
          onClose={() => setChecklistFor(null)}
        />
      )}
      {approveFor && <ApproveDialog order={approveFor} onClose={() => setApproveFor(null)} />}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Imaging worklist · HospitalOS</title>
      <WorklistPage />
    </>
  );
}
