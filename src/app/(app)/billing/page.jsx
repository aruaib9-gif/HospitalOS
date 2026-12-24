"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart3, ClipboardCheck, Plus, Receipt, Tag, Wallet } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import Stat from "@/components/ui-kit/Stat";
import StatusPill from "@/components/ui-kit/StatusPill";
import NewInvoiceDialog from "@/components/billing/NewInvoiceDialog";
import { useBillingBoard, useWorkspace } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";


const TONE = { open: "warning", part_paid: "info", paid: "success", void: "neutral" };

function BillingBoard() {
  const [includeClosed, setIncludeClosed] = useState(false);
  const { data, isLoading, error } = useBillingBoard(includeClosed);
  const { data: ws } = useWorkspace();
  const permissions = new Set(ws?.permissions || []);
  const invoices = data?.invoices || [];

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Finance"
        title="Billing & deposits"
        description="Invoices, receipts and money held on account. Every amount is recorded in kobo and every change is audited."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {permissions.has("payment.record") && (
              <Link
                href="/billing/cashier"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <Wallet className="h-3.5 w-3.5" strokeWidth={2} />
                Cashier console
              </Link>
            )}
            {permissions.has("tariff.edit") && (
              <Link
                href="/billing/tariff"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Tag className="h-3.5 w-3.5" strokeWidth={2} />
                Price lists
              </Link>
            )}
            {(permissions.has("refund.approve") || permissions.has("discount.approve")) && (
              <Link
                href="/billing/approvals"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={2} />
                Approvals
              </Link>
            )}
            {permissions.has("billing.report") && (
              <Link
                href="/billing/reports"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <BarChart3 className="h-3.5 w-3.5" strokeWidth={2} />
                Reports
              </Link>
            )}
            <Link
              href="/billing/deposits"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
            >
              Deposits
            </Link>
            {permissions.has("invoice.create") && (
              <NewInvoiceDialog
                trigger={
                  <Button>
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    New invoice
                  </Button>
                }
              />
            )}
          </div>
        }
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Outstanding" value={formatMoney(data?.outstanding_kobo || 0)} hint="Unpaid invoices on this screen" tone="warning" />
        <Stat label="Collected today" value={formatMoney(data?.collected_kobo || 0)} hint="Receipts issued since midnight" tone="success" />
        <Stat label="Deposits held" value={formatMoney(data?.deposits_held_kobo || 0)} hint="Patient money on account, not revenue" />
        <Stat
          label="Payer share"
          value={formatMoney(data?.claimable_kobo || 0)}
          hint="Covered by an HMO or company, claimable"
        />
      </div>

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-4 flex items-center justify-between">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          {includeClosed ? "All invoices" : "Open invoices"}
        </p>
        <button
          type="button"
          onClick={() => setIncludeClosed((v) => !v)}
          className="text-[11px] font-medium text-primary underline"
        >
          {includeClosed ? "Show only open" : "Include settled and void"}
        </button>
      </div>

      <Panel className="mt-2">
        {isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : invoices.length === 0 ? (
          <Empty
            title="No invoices here"
            hint="Raise one from a consultation, or press New invoice."
            icon={Receipt}
          />
        ) : (
          <ul className="divide-y divide-border">
            {invoices.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  href={`/billing/${invoice.id}`}
                  className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/60"
                >
                  <span className="w-[120px] shrink-0 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
                    {invoice.invoice_number}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {invoice.patient_name}
                    </p>
                    <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                      {invoice.mrn} · {(invoice.payer_type || "self_pay").replace(/_/g, " ")} ·{" "}
                      {formatDateTime(invoice.issued_at)}
                    </p>
                  </div>
                  <div className="hidden w-[110px] shrink-0 text-right sm:block">
                    <p className="text-[12px] font-medium tnum">{formatMoney(invoice.total_kobo)}</p>
                    <p className="font-mono text-[10px] text-muted-foreground tnum">
                      bal {formatMoney(invoice.balance_kobo)}
                    </p>
                  </div>
                  <StatusPill tone={TONE[invoice.status] || "neutral"}>
                    {invoice.status.replace(/_/g, " ")}
                  </StatusPill>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export default BillingBoard;
