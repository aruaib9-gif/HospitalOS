"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { discardUnmatchedStudy, reconcileStudy } from "@/lib/hospital/imagingReporting";
import { useImagingReconciliation } from "@/lib/hospital/queries";
import { formatDateTime } from "@/lib/hospital/format";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ImagingNav from "@/components/imaging/ImagingNav";
import SelectField from "@/components/ui/select-field";


function ReconcilePage() {
  const { data, error } = useImagingReconciliation();
  const queryClient = useQueryClient();
  const reconcile = useAction(reconcileStudy);
  const discard = useAction(discardUnmatchedStudy);
  const [choice, setChoice] = useState({});
  const [reason, setReason] = useState({});

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["hos", "imaging"] });

  const reconcileMutation = useMutation({
    mutationFn: ({ studyId, orderId }) => reconcile({ data: { studyId, orderId } }),
    onSuccess: () => { refresh(); toast.success("Reconciled by hand"); },
  });

  const discardMutation = useMutation({
    mutationFn: ({ studyId, note }) => discard({ data: { studyId, reason: note } }),
    onSuccess: () => { refresh(); toast.success("Discarded from the queue"); },
  });

  const studies = data?.studies || [];
  const candidates = data?.candidates || [];

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Diagnostics"
        title="PACS reconciliation"
        description="Studies whose accession number did not match an order. Nothing is attached to a patient by name — a person decides here, and the decision is audited."
      />

      <div className="mt-5">
        <ImagingNav />
      </div>

      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <div className="mt-4">
        <Panel title="Unmatched studies" meta={`${studies.length}`} bodyClassName="">
          {studies.length === 0 ? (
            <Empty title="Nothing to reconcile" hint="Every study the PACS sent matched its accession number." />
          ) : (
            studies.map((study) => (
              <div key={study.id} className="space-y-2 border-b border-border px-5 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-[12.5px]">
                    {study.study_description || "Unnamed study"}
                    <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                      accession {study.accession_number || "none"} · {study.study_instance_uid || "no UID"}
                    </span>
                  </span>
                  <span className="text-[10.5px] text-muted-foreground">
                    {study.instance_count || 0} images · {formatDateTime(study.received_at)}
                  </span>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Attach to order" className="min-w-[220px] flex-1">
                    <SelectField
                      className={inputClass}
                      value={choice[study.id] || ""}
                      onChange={(e) => setChoice((prev) => ({ ...prev, [study.id]: e.target.value }))}
                    >
                      <option value="">Choose an order…</option>
                      {candidates.map((order) => (
                        <option key={order.id} value={order.id}>
                          {order.patient_name} · {order.procedure_name} ·{" "}
                          {order.accession_number || order.order_number}
                        </option>
                      ))}
                    </SelectField>
                  </Field>
                  <Button
                    size="sm"
                    onClick={() =>
                      reconcileMutation.mutate({ studyId: study.id, orderId: choice[study.id] })
                    }
                    disabled={!choice[study.id] || reconcileMutation.isPending}
                  >
                    Attach
                  </Button>
                  <Field label="Or discard" className="min-w-[180px]">
                    <input
                      className={inputClass}
                      value={reason[study.id] || ""}
                      onChange={(e) => setReason((prev) => ({ ...prev, [study.id]: e.target.value }))}
                      placeholder="Reason"
                    />
                  </Field>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      discardMutation.mutate({ studyId: study.id, note: reason[study.id] || "" })
                    }
                    disabled={(reason[study.id] || "").trim().length < 5 || discardMutation.isPending}
                  >
                    Discard
                  </Button>
                </div>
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
      <title>PACS reconciliation · HospitalOS</title>
      <ReconcilePage />
    </>
  );
}
