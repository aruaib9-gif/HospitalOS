import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Field, { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { saveCarePackage } from "@/lib/hospital/packages";
import SelectField from "@/components/ui/select-field";

const EMPTY = { id: "", name: "", naira: "", months: 9, items: [{ code: "", quantity: 1 }], confidential: false, isActive: true };
const fromPackage = (p) => ({ id: p.id, name: p.name, naira: p.price_kobo / 100, months: p.months, items: p.items.map(({ code, quantity }) => ({ code, quantity })), confidential: !!p.confidential, isActive: p.is_active });

export default function PackageForm({ pkg, services, onClose }) {
  const [form, setForm] = useState(() => (pkg ? fromPackage(pkg) : EMPTY));
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const setItem = (index, patch) => set("items", form.items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const queryClient = useQueryClient();
  const fn = useAction(saveCarePackage);
  const save = useMutation({
    mutationFn: () => {
      const { naira, ...rest } = form;
      return fn({ data: { ...rest, months: Number(form.months), priceKobo: Math.round(Number(naira) * 100), items: form.items.map((i) => ({ code: i.code, quantity: Number(i.quantity) })) } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "care-packages"] });
      toast.success("Package saved");
      onClose();
    },
  });

  return (
    <Panel title={pkg ? `Edit ${pkg.name}` : "New package"}>
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_130px]">
          <Field label="Name">
            <input required minLength={3} maxLength={80} className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Antenatal care" />
          </Field>
          <Field label="Price (NGN)">
            <input required type="number" min="1" step="0.01" className={inputClass} value={form.naira} onChange={(e) => set("naira", e.target.value)} />
          </Field>
          <Field label="Months valid">
            <input required type="number" min="1" max="36" className={inputClass} value={form.months} onChange={(e) => set("months", e.target.value)} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium">What is included</legend>
          {form.items.map((item, index) => (
            <div key={index} className="flex gap-2">
              <SelectField required aria-label="Service" className={inputClass} value={item.code} onChange={(e) => setItem(index, { code: e.target.value })}>
                <option value="">Choose a service</option>
                {services.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
              <input required aria-label="How many" type="number" min="1" max="200" className={`${inputClass} max-w-[90px]`} value={item.quantity} onChange={(e) => setItem(index, { quantity: e.target.value })} />
              <Button variant="ghost" aria-label="Remove" disabled={form.items.length === 1} onClick={() => set("items", form.items.filter((_, i) => i !== index))}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => set("items", [...form.items, { code: "", quantity: 1 }])}>
            Add a service
          </Button>
        </fieldset>
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-1" checked={form.confidential} onChange={(e) => set("confidential", e.target.checked)} />
          Private. Parents of teenagers see &quot;Care package&quot; only. Tick this for antenatal and sexual health packages.
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
          On sale
        </label>
        {pkg && <p className="text-[12px] text-muted-foreground">Changes apply to new sales. Patients who already bought it keep what they paid for.</p>}
        <ErrorNote error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            Save package
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}
