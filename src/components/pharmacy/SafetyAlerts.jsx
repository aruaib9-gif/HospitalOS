import StatusPill from "@/components/ui-kit/StatusPill";

const TONE = { hard_stop: "danger", interruptive: "warning", passive: "neutral" };
const LABEL = { hard_stop: "Hard stop", interruptive: "Reason required", passive: "Note" };

export default function SafetyAlerts({ alerts = [], dense = false }) {
  if (!alerts.length) return null;
  return (
    <ul className={dense ? "space-y-1" : "space-y-2"}>
      {alerts.map((alert, index) => (
        <li
          key={`${alert.code}-${index}`}
          className="rounded-lg border border-border bg-muted/40 px-3 py-2"
        >
          <div className="flex items-start gap-2">
            <StatusPill tone={TONE[alert.tier] || "neutral"}>
              {LABEL[alert.tier] || alert.tier}
            </StatusPill>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-foreground">{alert.title}</p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {alert.detail}
              </p>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}