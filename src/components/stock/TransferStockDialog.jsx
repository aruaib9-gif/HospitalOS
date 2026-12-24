import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { transferStock } from "@/lib/hospital/stock";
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
import SelectField from "@/components/ui/select-field";

export default function TransferStockDialog({ open, onOpenChange, batch, stores = [] }) {
  const [form, setForm] = useState({ toStoreId: "", quantity: "", reason: "" });
  const queryClient = useQueryClient();
  const transfer = useAction(transferStock);

  const mutation = useMutation({
    mutationFn: () =>
      transfer({
        data: {
          batchId: batch.id,
          toStoreId: form.toStoreId,
          quantity: Number(form.quantity),
          reason: form.reason,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      toast.success("Stock transferred");
      setForm({ toStoreId: "", quantity: "", reason: "" });
      onOpenChange(false);
    },
  });

  if (!batch) return null;

  const destinations = stores.filter((s) => s.id !== batch.store_id);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const valid =
    form.toStoreId && Number(form.quantity) > 0 && Number(form.quantity) <= Number(batch.quantity) && form.reason.trim().length >= 3;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Transfer stock</DialogTitle>
          <DialogDescription>
            {batch.generic_name} · batch {batch.batch_no} · {batch.quantity} on hand · expires{" "}
            {batch.expiry_date}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          <Field label="To store">
            <SelectField className={inputClass} value={form.toStoreId} onChange={set("toStoreId")}>
              <option value="">Select a store</option>
              {destinations.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </SelectField>
          </Field>

          <Field label="Quantity">
            <input type="number" min="1" max={batch.quantity} className={inputClass} value={form.quantity} onChange={set("quantity")} />
          </Field>

          <Field label="Reason">
            <input className={inputClass} value={form.reason} onChange={set("reason")} placeholder="e.g. ward top-up" />
          </Field>

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!valid || mutation.isPending}>
              {mutation.isPending ? "Transferring…" : "Transfer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}