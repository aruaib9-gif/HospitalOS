import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { cancelLabOrder } from "@/lib/hospital/lab";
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

export default function CancelOrderDialog({ open, onOpenChange, order }) {
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const cancel = useAction(cancelLabOrder);

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useMutation({
    mutationFn: () => cancel({ data: { orderId: order.id, reason } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "lab"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter"] });
      toast.success("Order cancelled");
      onOpenChange(false);
    },
  });

  if (!order) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Cancel order</DialogTitle>
          <DialogDescription>
            {order.test_name} · {order.order_number}. Only an order not yet collected can be
            cancelled.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length >= 5) mutation.mutate();
          }}
        >
          <Field label="Reason" hint="At least 5 characters. Kept in the audit trail.">
            <input
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Ordered in error, repeat requested"
            />
          </Field>
          <ErrorNote error={mutation.error} />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Keep order
            </Button>
            <Button type="submit" size="sm" variant="danger" disabled={reason.trim().length < 5 || mutation.isPending}>
              Cancel order
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}