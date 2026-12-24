import { Receipt, Undo2 } from "lucide-react";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import Button from "@/components/ui-kit/Button";
import ReceiptDialog from "@/components/billing/ReceiptDialog";
import RefundDialog from "@/components/billing/RefundDialog";

export default function AccountReceipts({
  payments = [],
  patientName,
  mrn,
  facilityName,
  permissions,
}) {
  return (
    <Panel title="Receipts and refunds" meta={`${payments.length}`}>
      {payments.length === 0 ? (
        <Empty title="Nothing taken yet" icon={Receipt} />
      ) : (
        <ul className="divide-y divide-border">
          {payments.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  {payment.receipt_number} · {payment.type}
                </p>
                <p className="text-[12px]">
                  {formatMoney(payment.amount_kobo)} by{" "}
                  {String(payment.funding || "").replace(/_/g, " ")} ·{" "}
                  {formatDateTime(payment.received_at)}
                </p>
              </div>
              {payment.status === "pending" && (
                <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[hsl(var(--warning))]">
                  awaiting reconciliation
                </span>
              )}
              <ReceiptDialog
                payment={payment}
                patientName={patientName}
                mrn={mrn}
                facilityName={facilityName}
                trigger={
                  <Button size="sm" variant="ghost">
                    <Receipt className="h-3.5 w-3.5" strokeWidth={2} />
                    Receipt
                  </Button>
                }
              />
              {payment.type !== "refund" && permissions?.has("payment.refund") && (
                <RefundDialog
                  payment={payment}
                  trigger={
                    <Button size="sm" variant="ghost">
                      <Undo2 className="h-3.5 w-3.5" strokeWidth={2} />
                      Refund
                    </Button>
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}