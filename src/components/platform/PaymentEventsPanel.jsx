import { usePaymentEvents } from "@/lib/hospital/queries";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";

const TONE = {
  processed: "success",
  duplicate: "neutral",
  rejected: "danger",
  ignored: "neutral",
  error: "danger",
};

const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

export default function PaymentEventsPanel() {
  const { data } = usePaymentEvents();
  const items = data?.items || [];

  return (
    <Panel title="Payment events" meta="Provider callbacks">
      {items.length === 0 ? (
        <p className="p-4 text-[11.5px] leading-relaxed text-muted-foreground">
          No payment callbacks yet. Every callback is logged here whether its signature verified or
          not, so a rejected attempt is never invisible.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {items.map((event) => (
            <div key={event.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
              <StatusPill tone={TONE[event.outcome] || "neutral"}>{event.outcome}</StatusPill>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {event.reference || "no reference"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {event.source} · {event.signature_valid ? "signature valid" : "signature failed"}
                {event.amount_kobo ? ` · ${money(event.amount_kobo)}` : ""}
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground/80">
                {event.received_at ? formatDateTime(event.received_at) : ""}
              </span>
              {event.detail && (
                <p className="w-full text-[11px] leading-relaxed text-muted-foreground">
                  {event.detail}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}