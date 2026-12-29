import Panel from "@/components/ui-kit/Panel";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";

const money = (kobo) =>
  `₦${((kobo || 0) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TONE = { open: "warning", processing: "info", paid: "success", void: "neutral" };

export default function InvoicesPanel({ invoices, onPay, busy, canPay = false }) {
  const rows = invoices || [];

  return (
    <Panel title="Invoices" meta="Platform subscription">
      {rows.length === 0 ? (
        <p className="p-4 text-[11.5px] leading-relaxed text-muted-foreground">
          No invoices yet. One appears here when you start a payment.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {rows.map((invoice) => (
            <div key={invoice.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[11px] text-foreground">{invoice.invoice_number}</p>
                <p className="text-[11px] text-muted-foreground">
                  {invoice.description}
                  {invoice.period_start
                    ? ` · from ${new Date(invoice.period_start).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })}`
                    : ""}
                </p>
              </div>
              <span className="text-[12px] font-medium tnum">{money(invoice.total_kobo)}</span>
              <StatusPill tone={TONE[invoice.status] || "neutral"}>{invoice.status}</StatusPill>
              {invoice.status === "open" && onPay && canPay && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onPay(invoice.months || 1)}
                >
                  Pay
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}