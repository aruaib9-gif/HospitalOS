import { formatTime, waitLabel } from "@/lib/hospital/format";
import StatusPill from "@/components/ui-kit/StatusPill";

const TONE = {
  waiting_triage: "warning",
  triaged: "warning",
  waiting_doctor: "info",
  called: "primary",
  in_consultation: "primary",
  done: "success",
  left_unseen: "neutral",
};

const LABEL = {
  waiting_triage: "waiting triage",
  waiting_doctor: "waiting doctor",
  in_consultation: "in consultation",
  left_unseen: "left unseen",
};

// Reception projection: ticket number, position, status and time only. No chief
// complaint, no vitals, no priority colour — the server never sends them here.
export default function QueueTicketRow({ ticket }) {
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <span className="w-[86px] shrink-0 font-mono text-[12px] font-medium tnum text-foreground">
        {ticket.ticket_number}
      </span>
      <span className="w-8 shrink-0 font-mono text-[11px] tnum text-muted-foreground">
        #{ticket.position}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] text-foreground">{ticket.patient_name}</p>
        <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
          {ticket.mrn} · {ticket.clinic_name}
        </p>
      </div>
      <span className="hidden w-16 shrink-0 text-right font-mono text-[10.5px] text-muted-foreground tnum sm:block">
        {formatTime(ticket.checked_in_at)}
      </span>
      <span className="hidden w-14 shrink-0 text-right font-mono text-[10.5px] text-muted-foreground tnum md:block">
        {waitLabel(ticket.checked_in_at)}
      </span>
      <StatusPill tone={TONE[ticket.status] || "neutral"}>
        {LABEL[ticket.status] || ticket.status.replace(/_/g, " ")}
      </StatusPill>
    </li>
  );
}