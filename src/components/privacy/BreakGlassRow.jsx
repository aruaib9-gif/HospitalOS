import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { toast } from "sonner";
import Button from "@/components/ui-kit/Button";
import StatusPill from "@/components/ui-kit/StatusPill";
import { inputClass } from "@/components/ui-kit/Field";
import { formatDateTime } from "@/lib/hospital/format";
import { reviewBreakGlass } from "@/lib/hospital/audit";

const TONE = { pending: "warning", justified: "success", not_justified: "danger" };

export default function BreakGlassRow({ event }) {
  const queryClient = useQueryClient();
  const review = useAction(reviewBreakGlass);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const expired = new Date(event.expires_at).getTime() < Date.now();
  const overdue = event.review_status === "pending" && Date.now() - new Date(event.granted_at).getTime() > 24 * 3600_000;

  async function decide(outcome) {
    if (note.trim().length < 5) {
      toast.error("Add a short review note first.");
      return;
    }
    setBusy(true);
    try {
      await review({ data: { eventId: event.id, outcome, note: note.trim() } });
      await queryClient.invalidateQueries({ queryKey: ["hos", "breakglass"] });
      await queryClient.invalidateQueries({ queryKey: ["hos", "workspace"] });
      toast.success("Review recorded.");
      setNote("");
    } catch (error) {
      toast.error(error.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="space-y-2 border-b border-border px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {event.staff_name}
            <span className="font-mono text-[10px] text-muted-foreground">{event.staff_role}</span>
            <StatusPill tone={TONE[event.review_status] || "neutral"}>
              {event.review_status.replace("_", " ")}
            </StatusPill>
            {overdue && <StatusPill tone="danger">overdue review</StatusPill>}
            {expired && <StatusPill tone="neutral">expired</StatusPill>}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            Patient <span className="font-mono text-foreground">{event.patient_mrn || event.patient_id}</span> ·{" "}
            {formatDateTime(event.granted_at)} → {formatDateTime(event.expires_at)}
          </p>
          <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-foreground">
            “{event.reason}”
          </p>
        </div>
      </div>

      {event.review_status === "pending" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            className={`${inputClass} h-8 flex-1 py-1`}
            placeholder="Review note (required)"
            value={note}
            onChange={(changeEvent) => setNote(changeEvent.target.value)}
          />
          <Button size="sm" disabled={busy} onClick={() => decide("justified")}>
            Justified
          </Button>
          <Button size="sm" variant="danger" disabled={busy} onClick={() => decide("not_justified")}>
            Not justified
          </Button>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Reviewed by {event.reviewed_by_name} on {formatDateTime(event.reviewed_at)} — {event.review_note}
        </p>
      )}
    </li>
  );
}