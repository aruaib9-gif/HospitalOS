import Link from "next/link";
import { AlertTriangle, Baby, Droplets } from "lucide-react";
import { formatDateTime } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";
import { modalityLabel } from "@/lib/hospital/imagingReference";

const STATUS_TONE = {
  requested: "warning",
  awaiting_preauth: "warning",
  awaiting_approval: "danger",
  protocolled: "info",
  scheduled: "info",
  arrived: "primary",
  in_progress: "primary",
  acquired: "primary",
  preliminary: "primary",
  final: "success",
  released: "success",
  cancelled: "neutral",
  not_performed: "danger",
};

const URGENCY_TONE = { routine: "neutral", urgent: "warning", stat: "danger" };

export default function StudyRow({ order, action, meta, showLink = true }) {
  const side =
    order.laterality && order.laterality !== "none"
      ? order.laterality.toUpperCase()
      : "";

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-5 py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[13px] font-medium text-foreground">{order.patient_name}</span>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">
            {order.mrn}
          </span>
          {order.age != null && (
            <span className="text-[11px] text-muted-foreground">
              {order.age}y {order.sex ? `· ${order.sex}` : ""}
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12px] text-foreground">
            {order.procedure_name}
            {side && (
              <span className="ml-1.5 font-semibold uppercase tracking-wide text-[hsl(var(--critical))]">
                {side}
              </span>
            )}
          </span>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {modalityLabel(order.modality)}
          </span>
          {order.accession_number && (
            <span className="font-mono text-[10px] text-muted-foreground">
              {order.accession_number}
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusPill tone={STATUS_TONE[order.status] || "neutral"}>
            {String(order.status).replace(/_/g, " ")}
          </StatusPill>
          <StatusPill tone={URGENCY_TONE[order.urgency] || "neutral"}>{order.urgency}</StatusPill>
          {order.contrast && (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Droplets className="h-3 w-3" strokeWidth={2} /> contrast
            </span>
          )}
          {["possibly_pregnant", "pregnant"].includes(order.pregnancy_status) && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[hsl(var(--warning))]">
              <Baby className="h-3 w-3" strokeWidth={2} /> {order.pregnancy_status.replace(/_/g, " ")}
            </span>
          )}
          {order.preauth_required && order.preauth_status !== "approved" && (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-[hsl(var(--warning))]">
              <AlertTriangle className="h-3 w-3" strokeWidth={2} /> pre-auth {order.preauth_status}
            </span>
          )}
          {order.scheduled_at && (
            <span className="text-[10.5px] text-muted-foreground">
              {formatDateTime(order.scheduled_at)}
            </span>
          )}
          {meta}
        </div>
        {order.hold_reason && (
          <p className="mt-1 text-[11px] leading-relaxed text-[hsl(var(--critical))]">
            {order.hold_reason}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {action}
        {showLink && (
          <Link
            href={`/imaging/studies/${order.id}`}
            className="rounded-lg border border-border px-2.5 py-1 text-[11.5px] hover:bg-muted"
          >
            Open
          </Link>
        )}
      </div>
    </div>
  );
}