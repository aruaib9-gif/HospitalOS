import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { setBatchStatus } from "@/lib/hospital/stock";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import ReasonDialog from "@/components/pharmacy/ReasonDialog";
import AdjustStockDialog from "@/components/stock/AdjustStockDialog";
import TransferStockDialog from "@/components/stock/TransferStockDialog";
import { formatMoney } from "@/lib/hospital/format";

const TONE = { in_stock: "success", quarantined: "warning", expired: "danger", recalled: "danger" };

export default function BatchRow({ batch, permissions = [], stores = [], thresholdKobo = 0 }) {
  const [adjusting, setAdjusting] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [pendingStatus, setPendingStatus] = useState(null);
  const queryClient = useQueryClient();
  const setStatus = useAction(setBatchStatus);

  const canAdjust = permissions.includes("stock.adjust");
  const canTransfer = permissions.includes("stock.transfer");

  const mutation = useMutation({
    mutationFn: ({ status, reason }) => setStatus({ data: { batchId: batch.id, status, reason } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      setPendingStatus(null);
      toast.success("Batch updated");
    },
  });

  const storeName = stores.find((s) => s.id === batch.store_id)?.name || "—";

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-foreground">
            {batch.generic_name} <span className="text-muted-foreground">· {batch.brand_name}</span>
          </p>
          <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            batch {batch.batch_no} · exp {batch.expiry_date} · {batch.quantity} on hand ·{" "}
            {formatMoney(batch.value_kobo)} at cost · {storeName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {batch.expired && <StatusPill tone="danger">expired</StatusPill>}
          <StatusPill tone={TONE[batch.status] || "neutral"}>{batch.status.replace(/_/g, " ")}</StatusPill>

          {canAdjust && (
            <Button size="sm" variant="outline" onClick={() => setAdjusting(true)}>
              Adjust
            </Button>
          )}
          {canTransfer && batch.quantity > 0 && stores.length > 1 && (
            <Button size="sm" variant="ghost" onClick={() => setTransferring(true)}>
              Transfer
            </Button>
          )}
          {canAdjust && batch.status === "in_stock" && (
            <Button size="sm" variant="ghost" onClick={() => setPendingStatus("quarantined")}>
              Quarantine
            </Button>
          )}
          {canAdjust && batch.status === "quarantined" && (
            <Button size="sm" variant="ghost" onClick={() => setPendingStatus("in_stock")}>
              Release
            </Button>
          )}
          {canAdjust && batch.status !== "recalled" && (
            <Button size="sm" variant="ghost" onClick={() => setPendingStatus("recalled")}>
              Recall
            </Button>
          )}
        </div>
      </div>

      <div className="mt-2">
        <ErrorNote error={mutation.error} />
      </div>

      <AdjustStockDialog
        open={adjusting}
        onOpenChange={setAdjusting}
        batch={batch}
        thresholdKobo={thresholdKobo}
      />
      <TransferStockDialog
        open={transferring}
        onOpenChange={setTransferring}
        batch={batch}
        stores={stores}
      />
      <ReasonDialog
        open={!!pendingStatus}
        onOpenChange={(open) => !open && setPendingStatus(null)}
        title={`Set batch to ${(pendingStatus || "").replace(/_/g, " ")}`}
        description="A batch that is quarantined or recalled cannot be dispensed."
        label="Reason"
        confirmLabel="Update batch"
        tone={pendingStatus === "in_stock" ? "primary" : "danger"}
        busy={mutation.isPending}
        error={mutation.error}
        onConfirm={(reason) => mutation.mutate({ status: pendingStatus, reason })}
      />
    </li>
  );
}