import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import { completePrescription } from "@/lib/hospital/dispensing";
import Button from "@/components/ui-kit/Button";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { formatDateTime } from "@/lib/hospital/format";

// A prescription that has been fully dispensed but not yet closed by the pharmacist.
export default function CloseRow({ order, permissions = [] }) {
  const queryClient = useQueryClient();
  const close = useAction(completePrescription);

  const mutation = useMutation({
    mutationFn: () => close({ data: { orderId: order.id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hos", "pharmacy"] });
      queryClient.invalidateQueries({ queryKey: ["hos", "encounter", order.encounter_id] });
      toast.success("Prescription closed");
    },
  });

  return (
    <li className="px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-foreground">{order.drug_name}</p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {order.patient_name} · {order.mrn} · {order.quantity_dispensed} dispensed ·{" "}
            {formatDateTime(order.dispensed_at)}
          </p>
        </div>
        {permissions.includes("rx.dispense") && (
          <Button size="sm" variant="outline" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? "Closing…" : "Close"}
          </Button>
        )}
      </div>
      <div className="mt-1.5">
        <ErrorNote error={mutation.error} />
      </div>
    </li>
  );
}