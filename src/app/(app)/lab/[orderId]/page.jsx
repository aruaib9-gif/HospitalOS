"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { useAction } from "@/lib/rpc";
import { ArrowLeft, PenLine, Printer } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import StatusPill from "@/components/ui-kit/StatusPill";
import Button from "@/components/ui-kit/Button";
import LabNav from "@/components/lab/LabNav";
import LabReport from "@/components/lab/LabReport";
import ResultTrend from "@/components/lab/ResultTrend";
import AlertRow from "@/components/lab/AlertRow";
import CorrectionDialog from "@/components/lab/CorrectionDialog";
import CancelOrderDialog from "@/components/lab/CancelOrderDialog";
import ReleasePanel from "@/components/portal-desk/ReleasePanel";
import { recordLabPrint } from "@/lib/hospital/lab";
import { FLAG_LABEL, FLAG_TONE } from "@/lib/hospital/labReference";
import { formatDateTime } from "@/lib/hospital/format";
import { useLabAlerts, useLabOrder, useWorkspace } from "@/lib/hospital/queries";


const STATUS_TONE = {
  ordered: "warning",
  collected: "info",
  received: "info",
  in_progress: "info",
  resulted: "primary",
  validated: "primary",
  released: "success",
  rejected: "danger",
  cancelled: "neutral",
};

const TIMELINE = [
  ["Ordered", "ordered_at"],
  ["Collected", "collected_at"],
  ["Received", "received_at"],
  ["Resulted", "resulted_at"],
  ["Validated", "validated_at"],
  ["Released", "released_at"],
];

function OrderPage() {
  const { orderId } = useParams();
  const { data, isLoading, error } = useLabOrder(orderId);
  const workspace = useWorkspace();
  const alerts = useLabAlerts();
  const logPrint = useAction(recordLabPrint);
  const [correcting, setCorrecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1120px] px-4 py-7 sm:px-6 lg:px-9">
        <p className="text-[12.5px] text-muted-foreground">Loading result…</p>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[1120px] px-4 py-7 sm:px-6 lg:px-9">
        <ErrorNote error={error || new Error("Order not found.")} />
      </div>
    );
  }

  const { order, patient, results, alerts: orderAlerts, trend, lab } = data;
  const perms = workspace.data?.permissions || [];
  const canAmend = perms.includes("result.amend") && ["validated", "released"].includes(order.status);
  const canCancel = perms.includes("lab.order") && order.status === "ordered";
  const openAlerts = orderAlerts.filter((a) => ["open", "escalated"].includes(a.status));
  const current = results.find((r) => r.is_current) || null;

  async function print() {
    await logPrint({ data: { orderId } }).catch(() => null);
    window.print();
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6 lg:px-9 lg:py-9">
      <PageHeader
        eyebrow="Laboratory report"
        title={order.test_name}
        description={`${patient.patient_name} · ${patient.mrn} · ${order.order_number}`}
        actions={
          <>
            <Link
              href="/lab"
              className="no-print inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[12.5px] font-medium text-foreground hover:bg-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              Worklist
            </Link>
            {canCancel && (
              <Button
                variant="outline"
                size="md"
                className="no-print"
                onClick={() => setCancelling(true)}
              >
                Cancel order
              </Button>
            )}
            {canAmend && (
              <Button variant="outline" size="md" className="no-print" onClick={() => setCorrecting(true)}>
                <PenLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                Amend result
              </Button>
            )}
            <Button size="md" className="no-print" onClick={print}>
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              Print A4
            </Button>
          </>
        }
      />

      <div className="no-print mt-5">
        <LabNav alerts={alerts.data?.open_count || 0} />
      </div>

      <div className="no-print mt-4 flex flex-wrap items-center gap-2">
        <StatusPill tone={STATUS_TONE[order.status] || "neutral"}>{order.status}</StatusPill>
        <StatusPill tone={FLAG_TONE[order.result_flag] || "neutral"}>
          {FLAG_LABEL[order.result_flag] || order.result_flag || "no result"}
        </StatusPill>
        {order.result_version > 1 && <StatusPill tone="info">v{order.result_version}</StatusPill>}
        {order.entered_in_error && <StatusPill tone="danger">entered in error</StatusPill>}
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          ref {order.reference_range || "—"}
        </span>
      </div>

      {openAlerts.length > 0 && (
        <div className="no-print mt-4">
          <Panel title="Critical alert" meta="acknowledgement required">
            <ul className="divide-y divide-border">
              {openAlerts.map((alert) => (
                <AlertRow key={alert.id} alert={alert} />
              ))}
            </ul>
          </Panel>
        </div>
      )}

      <div className="mt-5">
        <LabReport order={order} patient={patient} results={results} lab={lab} />
      </div>

      <div className="no-print mt-4">
        <ReleasePanel orderId={orderId} />
      </div>

      <div className="no-print mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="Trend" meta={order.test_code}>
          <ResultTrend
            points={trend}
            low={current?.reference_low ?? null}
            high={current?.reference_high ?? null}
            unit={current?.unit || order.result_unit}
          />
        </Panel>

        <Panel title="Chain of custody">
          <ul className="divide-y divide-border">
            {TIMELINE.map(([label, key]) => (
              <li key={key} className="flex items-center justify-between gap-3 px-5 py-2">
                <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  {label}
                </span>
                <span className="text-[11.5px] text-foreground">{formatDateTime(order[key])}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 px-5 py-2">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Entered by
              </span>
              <span className="text-[11.5px] text-foreground">{order.entered_by_name || "—"}</span>
            </li>
            <li className="flex items-center justify-between gap-3 px-5 py-2">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Released by
              </span>
              <span className="text-[11.5px] text-foreground">{order.released_by_name || "—"}</span>
            </li>
          </ul>
        </Panel>
      </div>

      <CorrectionDialog open={correcting} onOpenChange={setCorrecting} order={order} />
      <CancelOrderDialog open={cancelling} onOpenChange={setCancelling} order={order} />
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Laboratory result · HospitalOS</title>
      <OrderPage />
    </>
  );
}
