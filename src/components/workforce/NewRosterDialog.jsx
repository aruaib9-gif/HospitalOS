import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createRoster } from "@/lib/hospital/roster";
import Button from "@/components/ui-kit/Button";
import Field, { inputClass } from "@/components/ui-kit/Field";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectField from "@/components/ui/select-field";

const nextMonday = () => {
  const now = new Date();
  const day = now.getDay();
  const delta = (8 - day) % 7 || 7;
  const d = new Date(now.getTime() + delta * 86_400_000);
  return d.toISOString().slice(0, 10);
};

export default function NewRosterDialog({ units, onClose }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const create = useAction(createRoster);
  const start = nextMonday();
  const [form, setForm] = useState({
    unitId: units[0]?.id || "",
    periodStart: start,
    periodEnd: new Date(new Date(`${start}T00:00:00Z`).getTime() + 27 * 86_400_000).toISOString().slice(0, 10),
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () => create({ data: form }),
    onSuccess: (roster) => {
      queryClient.invalidateQueries({ queryKey: ["hos", "workforce"] });
      toast.success("Draft roster created");
      onClose();
      router.push(`/workforce/roster/${roster.id}`);
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New roster</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Department">
            <SelectField className={inputClass} value={form.unitId} onChange={(e) => set("unitId", e.target.value)}>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </SelectField>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From">
              <input type="date" className={inputClass} value={form.periodStart} onChange={(e) => set("periodStart", e.target.value)} />
            </Field>
            <Field label="To">
              <input type="date" className={inputClass} value={form.periodEnd} onChange={(e) => set("periodEnd", e.target.value)} />
            </Field>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Four weeks is the usual period. Nothing is visible to staff until a manager publishes it.
          </p>
          <ErrorNote error={mutation.error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || !form.unitId}>
              {mutation.isPending ? "Creating…" : "Create draft"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}