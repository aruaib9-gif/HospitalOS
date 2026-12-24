"use client";

import { useState } from "react";
import Link from "next/link";
import { useAction } from "@/lib/rpc";
import { ArrowLeft, Download } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Stat from "@/components/ui-kit/Stat";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import BreakdownList from "@/components/finance/BreakdownList";
import DebtorTable from "@/components/finance/DebtorTable";
import { getJournalRows } from "@/lib/hospital/finance";
import { useFinanceBoard } from "@/lib/hospital/queries";
import { formatMoney } from "@/lib/hospital/format";


const todayLagos = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());

const COLUMNS = [
  "date",
  "receipt",
  "patient",
  "mrn",
  "service_line",
  "method",
  "type",
  "amount_naira",
  "cashier",
  "reference",
];

function ReportsPage() {
  const [date, setDate] = useState(todayLagos);
  const { data, isLoading, error } = useFinanceBoard(date);
  const journal = useAction(getJournalRows);
  const [exporting, setExporting] = useState(false);

  const totals = data?.totals || {};

  const exportCsv = async () => {
    setExporting(true);
    try {
      const result = await journal({ data: { date } });
      const escape = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
      const lines = [
        COLUMNS.join(","),
        ...(result?.rows || []).map((row) => COLUMNS.map((key) => escape(row[key])).join(",")),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `hospitalos-journal-${date}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Finance"
        title="Revenue & debtors"
        description="What came in, how it was paid, and who still owes. Deposits are money held on account, not revenue."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={exportCsv}
              disabled={exporting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2} />
              {exporting ? "Exporting…" : "Export CSV"}
            </button>
            <Link
              href="/billing"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
              Billing
            </Link>
          </div>
        }
      />

      <ErrorNote error={error} />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={formatMoney(totals.revenue_kobo || 0)} hint="Patient and payer settlements" />
        <Stat label="Deposits received" value={formatMoney(totals.deposits_kobo || 0)} hint="Held on account" />
        <Stat label="Refunds paid" value={formatMoney(totals.refunds_kobo || 0)} hint="Money returned" tone="warning" />
        <Stat label="Net collected" value={formatMoney(totals.collected_kobo || 0)} hint="Revenue + deposits − refunds" tone="success" />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Charges posted" value={formatMoney(totals.charges_kobo || 0)} hint="Services rendered today" />
        <Stat label="Payer share" value={formatMoney(totals.claimable_kobo || 0)} hint="Claimable from HMOs and companies" />
        <Stat label="Receipts issued" value={totals.receipts ?? 0} hint="Across all methods" />
        <Stat label="Outstanding" value={formatMoney(totals.outstanding_kobo || 0)} hint="Unpaid invoice balances" tone="warning" />
      </div>

      {isLoading && (
        <p className="mt-6 text-[12px] text-muted-foreground">Loading the day's figures…</p>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Panel title="By method">
          <BreakdownList rows={data?.methods || []} />
        </Panel>
        <Panel title="By service line">
          <BreakdownList rows={data?.lines || []} />
        </Panel>
        <Panel title="By cashier">
          <BreakdownList rows={data?.cashiers || []} />
        </Panel>
      </div>

      <Panel
        className="mt-4"
        title="Aged debtors"
        meta={formatMoney(data?.debtors?.total_kobo || 0)}
      >
        <DebtorTable debtors={data?.debtors} />
      </Panel>
    </div>
  );
}

export default ReportsPage;
