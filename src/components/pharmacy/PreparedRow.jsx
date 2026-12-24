import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { completeDispense, countersignDispense } from "@/lib/hospital/dispensing";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

// A dispense prepared by a technician, or a controlled drug waiting for a second
// authenticated user. Stock has not moved yet.
export default function PreparedRow({ dispense, permissions = [] }) {
  const queryClient = useQueryClient();
  const release = useAction(completeDispense);
  const countersign = useAction(countersignDispense);

  const canRelease = permissions.includes("rx.dispense");
  const awaiting = dispense.status === "awaiting_countersign";

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["hos", "pharmacy"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
    queryClient.invalidateQueries({ queryKey: ["hos", "encounter"] });
  };

  const mutation = useMutation({
    mutationFn: () =>
      awaiting
        ? countersign({ data: { dispenseId: dispense.id } })
        : release({ data: { dispenseId: dispense.id } }),
    onSuccess: () => {
      refresh();
      toast.success(awaiting ? "Countersigned and released" : "Released");
    },
  });

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-foreground">{dispense.drug_name}</p>
          <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {dispense.patient_name} · {dispense.mrn} · {dispense.quantity_total} unit(s) · prepared by{" "}
            {dispense.prepared_by_name} · {formatDateTime(dispense.prepared_at)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone={awaiting ? "warning" : "primary"}>
            {awaiting ? "awaiting second signature" : "awaiting pharmacist"}
          </StatusPill>
          {canRelease && (
            <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {awaiting ? "Countersign" : "Release"}
            </Button>
          )}
        </div>
      </div>
      <div className="mt-2">
        <ErrorNote error={mutation.error} />
      </div>
    </li>
  );
}