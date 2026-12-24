import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { correctResult, markEnteredInError } from "@/lib/hospital/lab";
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

export default function CorrectionDialog({ open, onOpenChange, order }) {
  const [mode, setMode] = useState("correct");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const correct = useAction(correctResult);
  const inError = useAction(markEnteredInError);

  useEffect(() => {
    if (!open) return;
    setMode("correct");
    setValue(order?.result_value || "");
    setReason("");
  }, [open, order]);

  const mutation = useMutation({
    mutationFn: () =>
      mode === "correct"
        ? correct({ data: { orderId: order.id, value, reason } })
        : inError({ data: { orderId: order.id, reason } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "patient"] });
      toast.success(mode === "correct" ? "Corrected — version retained" : "Marked entered in error");
      onOpenChange(false);
    },
  });

  if (!order) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Amend released result</DialogTitle>
          <DialogDescription>
            {order.test_name} · v{order.result_version || 1}. The earlier version stays visible.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length >= 10) mutation.mutate();
          }}
        >
          <div className="flex gap-1 rounded-lg border border-border p-1">
            {[
              { key: "correct", label: "Correct the value" },
              { key: "error", label: "Entered in error" },
            ].map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setMode(option.key)}
                className={
                  mode === option.key
                    ? "flex-1 rounded-md bg-muted px-2 py-1.5 text-[12px] font-medium text-foreground"
                    : "flex-1 rounded-md px-2 py-1.5 text-[12px] text-muted-foreground"
                }
              >
                {option.label}
              </button>
            ))}
          </div>

          {mode === "correct" && (
            <Field label="Corrected value">
              <input
                className={inputClass}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            </Field>
          )}

          <Field label="Reason" hint="At least 10 characters. Kept with the version.">
            <input
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Sample diluted; repeat on fresh specimen"
            />
          </Field>

          <ErrorNote error={mutation.error} />

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={reason.trim().length < 10 || mutation.isPending}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}