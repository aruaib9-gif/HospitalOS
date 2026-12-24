import { useRef } from "react";
import { Printer } from "lucide-react";
import Button from "@/components/ui-kit/Button";
import { formatDateTime } from "@/lib/hospital/format";
import { plainInstructions } from "@/lib/hospital/formulary";

// The dispensing label: patient name, drug, plain-English directions, batch and
// expiry. Printing is audited by the caller.
export default function DispenseLabel({ order, dispense, patient, facility, onPrint }) {
  const ref = useRef(null);

  const print = () => {
    if (onPrint) onPrint();
    const node = ref.current;
    if (!node) return;
    const win = window.open("", "_blank", "width=420,height=640");
    if (!win) return;
    win.document.write(
      `<html><head><title>Dispensing label</title></head><body style="font-family:system-ui,-apple-system,sans-serif;padding:18px;color:#111">${node.innerHTML}</body></html>`,
    );
    win.document.close();
    win.focus();
    win.print();
  };

  if (!order) return null;
  const batches = (dispense?.items || [])
    .map((item) => `${item.batch_no}${item.expiry_date ? ` (exp ${item.expiry_date})` : ""}`)
    .join(" · ");

  return (
    <div>
      <div
        ref={ref}
        className="rounded-lg border border-border bg-card p-4 text-[12px] leading-relaxed text-foreground"
      >
        <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          {facility || "Pharmacy"}
        </p>
        <p className="mt-1 text-[15px] font-semibold">{patient || "Patient"}</p>
        <p className="mt-2 text-[13px] font-medium">{order.drug_name}</p>
        <p className="mt-1">{plainInstructions(order)}</p>
        <p className="mt-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
          Qty {dispense?.quantity_total || order.quantity}
          {order.is_controlled ? " · CONTROLLED DRUG" : ""}
        </p>
        {batches && <p className="mt-1 text-[11px] text-muted-foreground">Batch {batches}</p>}
        <p className="mt-1 text-[11px] text-muted-foreground">
          {order.order_number} · {formatDateTime(dispense?.completed_at || new Date().toISOString())}
        </p>
        <p className="mt-2 border-t border-dashed border-border pt-2 text-[11px]">
          Keep out of reach of children. Return any unused medicine to the pharmacy.
        </p>
      </div>
      <Button size="sm" variant="outline" className="mt-3" onClick={print}>
        <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
        Print label
      </Button>
    </div>
  );
}