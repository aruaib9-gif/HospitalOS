"use client";

import { useState } from "react";
import {
  CalendarClock,
  PackagePlus,
  ReceiptText,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import BatchRow from "@/components/stock/BatchRow";
import ReorderRuleRow from "@/components/stock/ReorderRuleRow";
import ControlledRegister from "@/components/stock/ControlledRegister";
import ReceiveStockDialog from "@/components/stock/ReceiveStockDialog";
import { useStockBoard } from "@/lib/hospital/queries";
import { formatDateTime, formatMoney } from "@/lib/hospital/format";


function Kpi({ label, value, hint, tone = "text-foreground" }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className={`mt-1 font-heading text-[20px] font-semibold leading-none ${tone}`}>{value}</p>
      {hint && <p className="mt-1 text-[10.5px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function StockPage() {
  const { data, isLoading, error } = useStockBoard();
  const [receiving, setReceiving] = useState(false);

  const permissions = data?.permissions || [];
  const batches = data?.batches || [];
  const canReceive = permissions.includes("stock.receive");
  const canEditRules = permissions.includes("stock.approve");
  const draftRequests = (data?.requests || []).filter((r) => ["draft", "submitted"].includes(r.status));
  const unusable = batches.filter(
    (b) => b.quantity > 0 && (b.expired || ["quarantined", "recalled"].includes(b.status)),
  );

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Pharmacy"
        title="Stock, expiries and the register"
        description="Batches move only through recorded receipts, transfers, dispenses and approved adjustments. Value is held at cost, in kobo."
        actions={
          canReceive && (
            <Button size="md" onClick={() => setReceiving(true)}>
              <PackagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Receive stock
            </Button>
          )
        }
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Stock at cost" value={data ? formatMoney(data.stock_value_kobo) : "—"} hint="In-stock, unexpired" />
        <Kpi
          label="Expiring / expired"
          value={data ? formatMoney(data.expiry_value_kobo) : "—"}
          hint="90 days, plus already expired"
          tone="text-[hsl(var(--warning))]"
        />
        <Kpi
          label="Below reorder"
          value={data?.lowStock?.length ?? "—"}
          hint="Draft requests raised"
          tone="text-[hsl(var(--critical))]"
        />
        <Kpi label="Draft requests" value={draftRequests.length} hint="Awaiting procurement" />
      </div>

      <div className="mt-6 flex flex-col gap-4">
        <Panel title="Below reorder level" meta={`${data?.lowStock?.length ?? 0}`} action={<TriangleAlert className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : (data?.lowStock || []).length === 0 ? (
            <Empty title="Stock levels are healthy" hint="A medicine at or below its reorder level appears here." />
          ) : (
            <ul className="divide-y divide-border">
              {(data?.lowStock || []).map((medication) => (
                <ReorderRuleRow key={medication.id} medication={medication} canEdit={canEditRules} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Expiring within 90 days" meta={`${(data?.expiring || []).length}`} action={<CalendarClock className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {(data?.expiring || []).length === 0 ? (
            <Empty title="Nothing expiring soon" />
          ) : (
            <ul className="divide-y divide-border">
              {(data?.expiring || []).map((batch) => (
                <li key={batch.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-foreground">
                      {batch.generic_name} <span className="text-muted-foreground">· {batch.brand_name}</span>
                    </p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      batch {batch.batch_no} · expires {batch.expiry_date} · {batch.quantity} on hand
                    </p>
                  </div>
                  <StatusPill tone="warning">{formatMoney(batch.value_kobo)} at cost</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Expired, quarantined or recalled" meta={`${unusable.length}`} action={<ShieldAlert className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {unusable.length === 0 ? (
            <Empty title="No unusable stock" hint="Expired and quarantined batches cannot be dispensed." />
          ) : (
            <ul className="divide-y divide-border">
              {unusable.map((batch) => (
                <li key={batch.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-foreground">{batch.generic_name}</p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      batch {batch.batch_no} · exp {batch.expiry_date} · {batch.quantity} units ·{" "}
                      {formatMoney(batch.value_kobo)}
                    </p>
                  </div>
                  <StatusPill tone="danger">{batch.expired ? "expired" : batch.status.replace(/_/g, " ")}</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Batches" meta={`${batches.length}`}>
          {batches.length === 0 ? (
            <Empty title="No stock yet" hint="Receive goods to create the first batch." />
          ) : (
            <ul className="divide-y divide-border">
              {batches.slice(0, 60).map((batch) => (
                <BatchRow
                  key={batch.id}
                  batch={batch}
                  permissions={permissions}
                  stores={data?.stores || []}
                  thresholdKobo={data?.approval_threshold_kobo || 0}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Draft purchase requests" meta={`${draftRequests.length}`} action={<ReceiptText className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {draftRequests.length === 0 ? (
            <Empty title="No requests raised" hint="Requests are raised automatically when stock reaches its reorder level." />
          ) : (
            <ul className="divide-y divide-border">
              {draftRequests.map((request) => (
                <li key={request.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-foreground">{request.generic_name}</p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      qty {request.quantity} · reorder level {request.reorder_level} · raised by{" "}
                      {request.raised_by_name} · {formatDateTime(request.raised_at)}
                    </p>
                  </div>
                  <StatusPill tone={request.status === "submitted" ? "primary" : "neutral"}>
                    {request.status}
                  </StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Controlled drug register" meta={`${(data?.controlled || []).length}`}>
          <ControlledRegister entries={data?.controlled || []} balances={data?.controlledBalances || []} />
        </Panel>

        <Panel title="Alert overrides" meta="90 days">
          {!data?.safety || data.safety.overridden === 0 ? (
            <Empty title="No overrides recorded" hint="Interruptive alerts and their reasons appear here." />
          ) : (
            <div className="px-5 py-4">
              <p className="text-[12px] text-muted-foreground">
                {data.safety.overridden} of {data.safety.prescriptions} prescriptions carried a
                documented override ({Math.round((data.safety.overridden / data.safety.prescriptions) * 100)}%).
              </p>
              <ul className="mt-3 space-y-1.5">
                {data.safety.by_code.map((row) => (
                  <li key={row.code} className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
                      {row.code.replace(/_/g, " ")}
                    </span>
                    <span className="text-[12px] font-medium text-foreground">{row.count}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                Interactions: local curated list, not a licensed database
              </p>
            </div>
          )}
        </Panel>
      </div>

      <ReceiveStockDialog
        open={receiving}
        onOpenChange={setReceiving}
        products={data?.products || []}
        stores={data?.stores || []}
      />
    </div>
  );
}

export default StockPage;
