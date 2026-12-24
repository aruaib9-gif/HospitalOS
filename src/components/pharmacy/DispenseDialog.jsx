import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { markLabelPrinted, prepareDispense } from "@/lib/hospital/dispensing";
import { useDispenseOptions } from "@/lib/hospital/queries";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import DispenseLabel from "@/components/pharmacy/DispenseLabel";

// Batch picker. First-expiry-first-out is pre-filled; the pharmacist can change it.
// Expired and quarantined batches are shown but cannot be selected.
export default function DispenseDialog({ open, onOpenChange, order, facility }) {
  const { data, isLoading } = useDispenseOptions(order?.id, open);
  const [allocations, setAllocations] = useState({});
  const [counselling, setCounselling] = useState("");
  const [result, setResult] = useState(null);
  const queryClient = useQueryClient();

  const prepare = useAction(prepareDispense);
  const print = useAction(markLabelPrinted);

  useEffect(() => {
    if (!open || !data) return;
    let remaining = Number(data.order?.owed) || 0;
    const next = {};
    for (const batch of data.batches) {
      if (!batch.dispensible || remaining <= 0) continue;
      const take = Math.min(remaining, Number(batch.quantity));
      if (take > 0) {
        next[batch.id] = String(take);
        remaining -= take;
      }
    }
    setAllocations(next);
    setCounselling("");
    setResult(null);
  }, [open, data]);

  const mutation = useMutation({
    mutationFn: () =>
      prepare({
        data: {
          orderId: order.id,
          counselling: counselling || undefined,
          allocations: Object.entries(allocations)
            .filter(([, quantity]) => Number(quantity) > 0)
            .map(([batchId, quantity]) => ({ batchId, quantity: Number(quantity) })),
        },
      }),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "pharmacy"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter", order.encounter_id] });
      if (response?.needsRelease) {
        toast.success("Prepared — a pharmacist must release it");
        onOpenChange(false);
        return;
      }
      if (response?.needsCountersign) {
        toast.success("Controlled drug — awaiting a second user's signature");
        onOpenChange(false);
        return;
      }
      toast.success("Dispensed");
      setResult(response);
    },
  });

  const total = Object.values(allocations).reduce((sum, q) => sum + (Number(q) || 0), 0);
  const owed = Number(data?.order?.owed) || 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[640px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Dispense {order?.drug_name}</DialogTitle>
          <DialogDescription>
            {order?.patient_name} · {order?.mrn} · {owed} unit(s) owed
            {order?.is_controlled ? " · controlled drug, a second user must sign" : ""}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3">
            <p className="text-[12px] text-muted-foreground">
              Released{result.owed > 0 ? ` · ${result.owed} unit(s) still owed` : ""}. Give the label
              to the patient.
            </p>
            <DispenseLabel
              order={order}
              dispense={result.dispense}
              patient={order?.patient_name}
              facility={facility}
              onPrint={() => print.mutate({ dispenseId: result.dispense.id })}
            />
            <DialogFooter>
              <Button size="sm" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : isLoading || !data ? (
          <div className="space-y-2 py-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (total > 0 && total <= owed) mutation.mutate();
            }}
          >
            {data.batches.length === 0 ? (
              <p className="rounded-lg bg-[hsl(var(--warning))]/[0.08] px-3 py-2 text-[12px] text-[hsl(var(--warning))]">
                No stock of this medicine. Receive stock or transfer it from another store first.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.batches.map((batch) => (
                  <li key={batch.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium text-foreground">
                        {batch.brand_name || batch.generic_name}
                      </p>
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                        batch {batch.batch_no} · exp {batch.expiry_date} · {batch.quantity} on hand
                      </p>
                      {!batch.dispensible && (
                        <p className="mt-1 text-[10.5px] text-[hsl(var(--critical))]">
                          {batch.expired ? "Expired — cannot be dispensed" : `Status ${batch.status}`}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill tone={batch.dispensible ? "success" : "danger"}>
                        {batch.dispensible ? "usable" : "blocked"}
                      </StatusPill>
                      <input
                        type="number"
                        min="0"
                        max={batch.quantity}
                        step="0.01"
                        disabled={!batch.dispensible}
                        className="h-8 w-20 rounded-lg border border-input bg-card px-2 text-[12px] disabled:opacity-40"
                        value={allocations[batch.id] || ""}
                        onChange={(event) =>
                          setAllocations((prev) => ({ ...prev, [batch.id]: event.target.value }))
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <Field label="Counselling given">
              <textarea
                className={inputClass}
                rows={2}
                value={counselling}
                onChange={(event) => setCounselling(event.target.value)}
                placeholder="e.g. take with food; finish the full course"
              />
            </Field>

            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <span>
                {total} of {owed} unit(s)
              </span>
              <span>{data.on_hand} in stock</span>
            </div>

            <ErrorNote error={mutation.error} />

            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!total || total > owed || mutation.isPending}>
                {mutation.isPending ? "Releasing…" : "Release & label"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}