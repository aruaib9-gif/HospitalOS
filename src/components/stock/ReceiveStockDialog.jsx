import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { receiveStock } from "@/lib/hospital/stock";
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

export default function ReceiveStockDialog({ open, onOpenChange, products = [], stores = [] }) {
  const [form, setForm] = useState({
    productId: "",
    storeId: stores[0]?.id || "",
    batchNo: "",
    expiryDate: "",
    quantity: "",
    cost: "",
    supplier: "",
  });
  const queryClient = useQueryClient();
  const receive = useAction(receiveStock);

  const mutation = useMutation({
    mutationFn: () =>
      receive({
        data: {
          productId: form.productId,
          storeId: form.storeId || stores[0]?.id,
          batchNo: form.batchNo,
          expiryDate: form.expiryDate,
          quantity: Number(form.quantity),
          costKobo: Math.round(Number(form.cost) * 100),
          supplier: form.supplier || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      toast.success("Stock received");
      setForm((prev) => ({ ...prev, batchNo: "", quantity: "", cost: "" }));
      onOpenChange(false);
    },
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const valid =
    form.productId && (form.storeId || stores[0]) && form.batchNo.trim() && form.expiryDate && Number(form.quantity) > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receive stock</DialogTitle>
          <DialogDescription>
            Record goods received against a batch: expiry, cost and supplier. NAFDAC numbers are
            confirmed from the pack.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          <Field label="Product">
            <SelectField className={inputClass} value={form.productId} onChange={set("productId")}>
              <option value="">Select a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.generic_name} · {p.brand_name}
                </option>
              ))}
            </SelectField>
          </Field>

          <Field label="Store">
            <SelectField
              className={inputClass}
              value={form.storeId || stores[0]?.id || ""}
              onChange={set("storeId")}
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </SelectField>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Batch number">
              <input className={inputClass} value={form.batchNo} onChange={set("batchNo")} placeholder="from the pack" />
            </Field>
            <Field label="Expiry date">
              <input type="date" className={inputClass} value={form.expiryDate} onChange={set("expiryDate")} />
            </Field>
            <Field label="Quantity">
              <input type="number" min="1" className={inputClass} value={form.quantity} onChange={set("quantity")} />
            </Field>
            <Field label="Unit cost (₦)">
              <input type="number" min="0" step="0.01" className={inputClass} value={form.cost} onChange={set("cost")} />
            </Field>
          </div>

          <Field label="Supplier">
            <input className={inputClass} value={form.supplier} onChange={set("supplier")} placeholder="e.g. Fidson Healthcare" />
          </Field>

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!valid || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Receive"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}