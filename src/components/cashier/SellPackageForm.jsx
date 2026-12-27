import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import { dayOf } from "@/lib/hospital/accountCore";
import { formatMoney } from "@/lib/hospital/format";
import { sellPackage } from "@/lib/hospital/packages";
import SelectField from "@/components/ui/select-field";

export default function SellPackageForm({ patientId, onSale }) {
  const [form, setForm] = useState(() => ({ carePackageId: "", instalments: 1, firstDate: dayOf(new Date().toISOString()) }));
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const queryClient = useQueryClient();
  const fn = useAction(sellPackage);
  const sell = useMutation({
    mutationFn: () => fn({ data: { ...form, patientId, instalments: Number(form.instalments) } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos"] });
      setForm((prev) => ({ ...prev, carePackageId: "" }));
      toast.success("Package added");
    },
  });
  return (
    <form
      className="space-y-3 border-t border-border p-5 first:border-0"
      onSubmit={(event) => {
        event.preventDefault();
        sell.mutate();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Add a package" className="min-w-[220px] flex-1">
          <SelectField required className={inputClass} value={form.carePackageId} onChange={set("carePackageId")}>
            <option value="">Choose</option>
            {onSale.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}, {formatMoney(p.price_kobo)}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Monthly payments" className="w-[130px]">
          <input required type="number" min="1" max="24" className={inputClass} value={form.instalments} onChange={set("instalments")} />
        </Field>
        <Field label="First payment" className="w-[160px]">
          <input required type="date" className={inputClass} value={form.firstDate} onChange={set("firstDate")} />
        </Field>
        <Button type="submit" disabled={sell.isPending || !form.carePackageId}>
          Add
        </Button>
      </div>
      <ErrorNote error={sell.error} />
    </form>
  );
}
