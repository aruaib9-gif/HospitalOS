import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { adjustStock } from "@/lib/hospital/stock";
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
import { formatMoney } from "@/lib/hospital/format";
import SelectField from "@/components/ui/select-field";

// Damage, expiry write-off, count variance or a return. Above the threshold a
// second approver must be named, and the movement records both people.
export default function AdjustStockDialog({ open, onOpenChange, batch, thresholdKobo }) {
  const [form, setForm] = useState({ kind: "adjustment", delta: "", reason: "", approvedByName: "" });
  const queryClient = useQueryClient();
  const adjust = useAction(adjustStock);

  const mutation = useMutation({
    mutationFn: () =>
      adjust({
        data: {
          batchId: batch.id,
          quantityDelta: Number(form.delta),
          kind: form.kind,
          reason: form.reason,
          approvedByName: form.approvedByName || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      toast.success("Stock adjusted");
      setForm({ kind: "adjustment", delta: "", reason: "", approvedByName: "" });
      onOpenChange(false);
    },
  });

  if (!batch) return null;

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const value = Math.abs(Number(form.delta) || 0) * (Number(batch.cost_kobo) || 0);
  const needsApprover = value >= thresholdKobo;
  const valid = Number(form.delta) !== 0 && form.reason.trim().length >= 5 && (!needsApprover || form.approvedByName.trim().length > 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[500px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Adjust stock</DialogTitle>
          <DialogDescription>
            {batch.generic_name} · batch {batch.batch_no} · {batch.quantity} on hand ·{" "}
            {formatMoney(batch.cost_kobo)} per unit
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          <Field label="Movement">
            <SelectField className={inputClass} value={form.kind} onChange={set("kind")}>
              <option value="adjustment">Count adjustment</option>
              <option value="write_off">Write-off (damage / expiry)</option>
              <option value="return">Return to stock</option>
            </SelectField>
          </Field>

          <Field label="Quantity change" hint="Negative removes units, positive adds them.">
            <input type="number" className={inputClass} value={form.delta} onChange={set("delta")} placeholder="e.g. -5" />
          </Field>

          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            Value moved {formatMoney(value)}
            {needsApprover ? " · second approver required" : ""}
          </p>

          {needsApprover && (
            <Field label="Approved by" hint="Full name of an active staff member other than you.">
              <input className={inputClass} value={form.approvedByName} onChange={set("approvedByName")} placeholder="Pharmacy manager's name" />
            </Field>
          )}

          <Field label="Reason">
            <textarea className={inputClass} rows={2} value={form.reason} onChange={set("reason")} placeholder="e.g. 5 vials broken in transit" />
          </Field>

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="danger" disabled={!valid || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Record adjustment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}