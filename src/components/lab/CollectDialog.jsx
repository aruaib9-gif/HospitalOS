import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { collectSample } from "@/lib/hospital/lab";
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

export default function CollectDialog({ open, onOpenChange, patient, orders, policy }) {
  const [barcode, setBarcode] = useState("");
  const [selected, setSelected] = useState([]);
  const [override, setOverride] = useState("");
  const queryClient = useQueryClient();
  const collect = useAction(collectSample);

  useEffect(() => {
    if (!open) return;
    setBarcode("");
    setSelected(orders.map((o) => o.id));
    setOverride("");
    // Reset only when the dialog opens, not on every list refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      collect({
        data: {
          patientId: patient.id,
          orderIds: selected,
          barcode,
          overrideReason: override || undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "board"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "patient"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter"] });
      toast.success("Specimen collected");
      onOpenChange(false);
    },
  });

  const toggle = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const chosen = orders.filter((o) => selected.includes(o.id));
  const unpaid = chosen.filter((o) => o.payment_status !== "paid");
  const needsOverride = policy?.payBeforeService && unpaid.length > 0;
  const urgentOnly = unpaid.every((o) => ["urgent", "stat"].includes(o.priority));
  const blocked = needsOverride && (!urgentOnly || override.trim().length < 5);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Collect specimen</DialogTitle>
          <DialogDescription>
            {patient.patient_name} · {patient.mrn} · {patient.age ?? "—"} yrs · {patient.sex || "—"}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!blocked && selected.length) mutation.mutate();
          }}
        >
          <Field
            label="Scan the sample barcode"
            hint="The scan must match this patient's MRN. A mismatch blocks collection."
          >
            <input
              autoFocus
              className={inputClass}
              value={barcode}
              onChange={(event) => setBarcode(event.target.value)}
              placeholder={`Expected: ${patient.mrn}`}
              aria-label="Barcode"
            />
          </Field>

          <fieldset className="rounded-lg border border-border">
            <legend className="px-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Specimens
            </legend>
            <ul className="divide-y divide-border">
              {orders.map((order) => (
                <li key={order.id} className="flex items-center gap-2 px-3 py-2">
                  <input
                    type="checkbox"
                    id={`collect-${order.id}`}
                    checked={selected.includes(order.id)}
                    onChange={() => toggle(order.id)}
                    className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                  />
                  <label htmlFor={`collect-${order.id}`} className="min-w-0 flex-1 text-[12px]">
                    <span className="text-foreground">{order.test_name}</span>
                    <span className="ml-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      {order.container || order.specimen} · {order.priority}
                    </span>
                  </label>
                  {order.payment_status === "unpaid" && (
                    <span className="font-mono text-[9.5px] uppercase text-[hsl(var(--critical))]">
                      unpaid
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </fieldset>

          {needsOverride && (
            <Field
              label="Override reason"
              hint={
                urgentOnly
                  ? "This facility collects only after payment. An urgent or STAT order may proceed with a stated reason."
                  : "Only urgent or STAT orders may be collected before payment. Send the patient to billing."
              }
            >
              <input
                className={inputClass}
                value={override}
                onChange={(event) => setOverride(event.target.value)}
                placeholder="e.g. STAT potassium, patient settling at billing"
              />
            </Field>
          )}

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!barcode.trim() || !selected.length || blocked || mutation.isPending}
            >
              Confirm collection
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}