import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createInvoice } from "@/lib/hospital/billing";
import { useTariff } from "@/lib/hospital/queries";
import { formatMoney } from "@/lib/hospital/format";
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
import PatientPicker from "@/components/patient/PatientPicker";
import SelectField from "@/components/ui/select-field";

export default function NewInvoiceDialog({ trigger }) {
  const [open, setOpen] = useState(false);
  const [patient, setPatient] = useState(null);
  const [lines, setLines] = useState([]);
  const [pick, setPick] = useState("");
  const [discount, setDiscount] = useState("");
  const [notes, setNotes] = useState("");
  const { data: tariff } = useTariff();
  const queryClient = useQueryClient();
  const router = useRouter();
  const create = useAction(createInvoice);

  const items = tariff?.items || [];
  const subtotal = lines.reduce((sum, l) => sum + l.line_total_kobo, 0);
  const discountKobo = Math.min(Math.round((Number(discount) || 0) * 100), subtotal);
  const total = subtotal - discountKobo;

  const addLine = () => {
    const item = items.find((i) => i.id === pick);
    if (!item) return;
    setLines((prev) => [
      ...prev,
      {
        key: `${item.id}-${prev.length}`,
        tariffId: item.id,
        code: item.code,
        name: item.name,
        quantity: 1,
        unit_price_kobo: Number(item.price_kobo) || 0,
        line_total_kobo: Number(item.price_kobo) || 0,
      },
    ]);
    setPick("");
  };

  const setQuantity = (key, value) => {
    const quantity = Math.max(0.01, Number(value) || 0);
    setLines((prev) =>
      prev.map((l) =>
        l.key === key
          ? { ...l, quantity, line_total_kobo: Math.round(quantity * l.unit_price_kobo) }
          : l,
      ),
    );
  };

  const reset = () => {
    setPatient(null);
    setLines([]);
    setPick("");
    setDiscount("");
    setNotes("");
  };

  const mutation = useMutation({
    mutationFn: (payload) => create({ data: payload }),
    onSuccess: (invoice) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "billing"] });
      toast.success(`${invoice.invoice_number} raised`);
      setOpen(false);
      reset();
      router.push(`/billing/${invoice.id}`);
    },
  });

  const submit = (event) => {
    event.preventDefault();
    if (!patient) return toast.error("Choose the patient first.");
    if (!lines.length) return toast.error("Add at least one line item.");
    mutation.mutate({
      patientId: patient.id,
      lines: lines.map((l) => ({
        tariffId: l.tariffId,
        code: l.code,
        name: l.name,
        quantity: l.quantity,
      })),
      discountKobo,
      notes,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-[680px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-[19px] tracking-[-0.02em]">
            Raise an invoice
          </DialogTitle>
          <DialogDescription className="text-[12px] text-muted-foreground">
            Line prices come from the facility's price list, never from this screen.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Patient
            </p>
            <PatientPicker value={patient} onSelect={setPatient} autoFocus />
          </div>

          <div>
            <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Line items
            </p>
            <div className="flex gap-2">
              <SelectField className={inputClass} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a price-list item…</option>
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} — {formatMoney(i.price_kobo)}
                  </option>
                ))}
              </SelectField>
              <Button variant="outline" onClick={addLine} disabled={!pick}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Add
              </Button>
            </div>

            {lines.length === 0 ? (
              <p className="mt-2 rounded-lg border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                {items.length ? "No items yet." : "The price list is empty. Add items under Billing → Price list."}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                {lines.map((l) => (
                  <li key={l.key} className="flex items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium">{l.name}</p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                        {l.code} · {formatMoney(l.unit_price_kobo)} each
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0.01"
                      step="1"
                      value={l.quantity}
                      onChange={(e) => setQuantity(l.key, e.target.value)}
                      className="w-16 rounded-md border border-input bg-card px-2 py-1 text-right text-[12px] tnum"
                      aria-label={`Quantity for ${l.name}`}
                    />
                    <span className="w-24 text-right text-[12.5px] font-medium tnum">
                      {formatMoney(l.line_total_kobo)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                      className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-[hsl(var(--critical))]"
                      aria-label={`Remove ${l.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Discount (NGN)" hint="Optional. Cannot exceed the subtotal.">
              <input
                type="number"
                min="0"
                step="0.01"
                className={inputClass}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </Field>
            <Field label="Note">
              <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-muted/60 px-4 py-3">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
              Subtotal {formatMoney(subtotal)}
              {discountKobo > 0 && <> · discount {formatMoney(discountKobo)}</>}
            </div>
            <p className="font-heading text-[18px] font-semibold tnum">{formatMoney(total)}</p>
          </div>

          <ErrorNote error={mutation.error} />

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending || !patient || !lines.length}>
              {mutation.isPending ? "Raising…" : "Raise invoice"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}