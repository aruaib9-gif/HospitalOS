import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveTariffItem } from "@/lib/hospital/billing";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import SelectField from "@/components/ui/select-field";

const CATEGORIES = [
  { value: "consultation", label: "Consultation" },
  { value: "procedure", label: "Procedure" },
  { value: "laboratory", label: "Laboratory" },
  { value: "pharmacy", label: "Pharmacy" },
  { value: "bed", label: "Bed / admission" },
  { value: "other", label: "Other" },
];

export default function TariffDialog({ item, trigger }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    code: item?.code || "",
    name: item?.name || "",
    category: item?.category || "consultation",
    price: item ? (Number(item.price_kobo) / 100).toFixed(2) : "",
    note: item?.note || "",
    isActive: item ? item.is_active !== false : true,
  });
  const queryClient = useQueryClient();
  const save = useAction(saveTariffItem);

  const mutation = useMutation({
    mutationFn: (payload) => save({ data: payload }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      toast.success(`${saved.name} saved`);
      setOpen(false);
    },
  });

  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const submit = (event) => {
    event.preventDefault();
    const naira = Number(form.price);
    if (!Number.isFinite(naira) || naira <= 0) {
      toast.error("Enter a price greater than zero.");
      return;
    }
    mutation.mutate({
      id: item?.id,
      code: form.code,
      name: form.name,
      category: form.category,
      priceKobo: Math.round(naira * 100),
      note: form.note,
      isActive: form.isActive,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            {item ? "Edit price-list item" : "Add price-list item"}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            Prices are stored in kobo. An invoice line always takes the price from this list.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
            <Field label="Code">
              <input required className={inputClass} value={form.code} onChange={set("code")} placeholder="CONS-01" />
            </Field>
            <Field label="Item">
              <input required className={inputClass} value={form.name} onChange={set("name")} placeholder="General consultation" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category">
              <SelectField className={inputClass} value={form.category} onChange={set("category")}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Price (NGN)">
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                className={inputClass}
                value={form.price}
                onChange={set("price")}
              />
            </Field>
          </div>
          <Field label="Note">
            <input className={inputClass} value={form.note} onChange={set("note")} />
          </Field>
          <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={set("isActive")}
              className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
            />
            Available for new invoices
          </label>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save item"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}