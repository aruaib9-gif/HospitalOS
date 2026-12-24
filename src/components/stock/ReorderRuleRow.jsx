import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { saveReorderRule } from "@/lib/hospital/stock";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import ErrorNote from "@/components/ui-kit/ErrorNote";

export default function ReorderRuleRow({ medication, canEdit }) {
  const [level, setLevel] = useState(String(medication.reorder_level ?? 0));
  const [quantity, setQuantity] = useState(String(medication.reorder_qty ?? 0));
  const queryClient = useQueryClient();
  const save = useAction(saveReorderRule);

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          medicationCode: medication.code,
          level: Number(level) || 0,
          quantity: Number(quantity) || 0,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "stock"] });
      toast.success("Reorder rule saved");
    },
  });

  const short = Number(medication.on_hand) <= Number(medication.reorder_level);

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-foreground">{medication.generic_name}</p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {medication.on_hand} on hand · level {medication.reorder_level}
          </p>
        </div>
        <StatusPill tone={short ? "danger" : "success"}>{short ? "below reorder" : "ok"}</StatusPill>
        {canEdit && (
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min="0"
              aria-label="Reorder level"
              className="h-8 w-16 rounded-lg border border-input bg-card px-2 text-[12px]"
              value={level}
              onChange={(event) => setLevel(event.target.value)}
            />
            <input
              type="number"
              min="0"
              aria-label="Reorder quantity"
              className="h-8 w-16 rounded-lg border border-input bg-card px-2 text-[12px]"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            <Button size="sm" variant="outline" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              Save
            </Button>
          </div>
        )}
      </div>
      <div className="mt-1.5">
        <ErrorNote error={mutation.error} />
      </div>
    </li>
  );
}