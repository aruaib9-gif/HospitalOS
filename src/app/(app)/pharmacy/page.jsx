"use client";

import Link from "next/link";
import { Boxes, ClipboardCheck, PackageCheck, Pill, TriangleAlert } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PrescriptionRow from "@/components/pharmacy/PrescriptionRow";
import PreparedRow from "@/components/pharmacy/PreparedRow";
import CloseRow from "@/components/pharmacy/CloseRow";
import { usePharmacyWorkspace, useWorkspace } from "@/lib/hospital/queries";


const OPEN = ["active", "partially_dispensed", "prescribed"];

function Kpi({ label, value, hint, tone = "text-foreground" }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className={`mt-1 font-heading text-[22px] font-semibold leading-none ${tone}`}>{value}</p>
      {hint && <p className="mt-1 text-[10.5px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function PharmacyQueue() {
  const { data, isLoading, error } = usePharmacyWorkspace();
  const { data: ws } = useWorkspace();
  const facility = ws?.tenant?.name;

  const queue = data?.queue || [];
  const prepared = data?.prepared || [];
  const permissions = data?.permissions || [];

  const toReview = queue.filter((o) => o.status !== "draft" && o.review_status === "pending");
  const ready = queue.filter(
    (o) =>
      OPEN.includes(o.status) &&
      o.review_status !== "queried" &&
      o.review_status !== "rejected" &&
      o.status !== "draft",
  );

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Pharmacy"
        title="Dispensing queue"
        description="Review, substitute, dispense from a specific batch and print a label. Stock leaves the shelf only when a pharmacist releases it."
        actions={
          <Link
            href="/pharmacy/stock"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12.5px] font-medium text-foreground hover:bg-muted"
          >
            <Boxes className="h-3.5 w-3.5" strokeWidth={1.75} />
            Stock &amp; expiries
          </Link>
        }
      />

      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="To review" value={data?.stats?.to_review ?? "—"} hint="Awaiting a pharmacist" tone="text-[hsl(var(--warning))]" />
        <Kpi label="To dispense" value={data?.stats?.to_dispense ?? "—"} hint="Signed prescriptions" />
        <Kpi
          label="Awaiting signature"
          value={(data?.stats?.prepared || 0) + (data?.stats?.awaiting_countersign || 0)}
          hint="Prepared or controlled"
          tone="text-[hsl(var(--info))]"
        />
        <Kpi label="Owing" value={data?.stats?.owed_patients ?? "—"} hint="Patients with a balance" tone="text-[hsl(var(--critical))]" />
      </div>

      <div className="mt-6 flex flex-col gap-4">
        {prepared.length > 0 && (
          <Panel title="Prepared & awaiting signature" meta={`${prepared.length}`}>
            <ul className="divide-y divide-border">
              {prepared.map((dispense) => (
                <PreparedRow key={dispense.id} dispense={dispense} permissions={permissions} />
              ))}
            </ul>
          </Panel>
        )}

        <Panel title="Awaiting review" meta={`${toReview.length}`} action={<ClipboardCheck className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : toReview.length === 0 ? (
            <Empty title="Nothing to review" hint="Prescriptions written in consultation appear here." icon={ClipboardCheck} />
          ) : (
            <ul className="divide-y divide-border">
              {toReview.map((order) => (
                <PrescriptionRow
                  key={order.id}
                  order={order}
                  permissions={permissions}
                  facility={facility}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Ready to dispense" meta={`${ready.length}`} action={<Pill className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {ready.length === 0 ? (
            <Empty title="Queue is clear" hint="Signed prescriptions appear here." icon={Pill} />
          ) : (
            <ul className="divide-y divide-border">
              {ready.map((order) => (
                <PrescriptionRow
                  key={order.id}
                  order={order}
                  permissions={permissions}
                  facility={facility}
                />
              ))}
            </ul>
          )}
        </Panel>

        {(data?.closable || []).length > 0 && (
          <Panel title="Awaiting closure" meta={`${data.closable.length}`}>
            <ul className="divide-y divide-border">
              {data.closable.map((order) => (
                <CloseRow key={order.id} order={order} permissions={permissions} />
              ))}
            </ul>
          </Panel>
        )}

        <Panel title="Balances owed" meta={`${(data?.owed || []).length}`} action={<TriangleAlert className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {(data?.owed || []).length === 0 ? (
            <Empty title="Nothing owed" hint="A partial dispense leaves a balance here until it is supplied." />
          ) : (
            <ul className="divide-y divide-border">
              {(data?.owed || []).map((row) => (
                <li key={row.patient_id} className="px-5 py-3">
                  <p className="text-[12.5px] font-medium text-foreground">
                    {row.patient_name} <span className="font-mono text-[10px] text-muted-foreground">{row.mrn}</span>
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {row.items
                      .map((item) => `${item.drug_name}: ${item.owed}`)
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recently dispensed" meta={`${(data?.recent || []).length}`} action={<PackageCheck className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}>
          {(data?.recent || []).length === 0 ? (
            <Empty title="Nothing dispensed yet" />
          ) : (
            <ul className="divide-y divide-border">
              {(data?.recent || []).map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-foreground">{row.drug_name}</p>
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
                      {row.patient_name} · {row.quantity_total} unit(s) · {row.completed_by_name}
                      {row.countersign_by_name ? ` + ${row.countersign_by_name}` : ""}
                    </p>
                  </div>
                  {row.label_printed_at && (
                    <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                      label printed
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default PharmacyQueue;
