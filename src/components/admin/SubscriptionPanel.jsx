import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { MODULES } from "@/lib/hospital/entitlement";
import { formatDateTime } from "@/lib/hospital/format";
import { useEntitlement } from "@/lib/hospital/queries";

const TONE = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  restricted: "danger",
  suspended: "danger",
  expired: "danger",
  cancelled: "neutral",
  unmanaged: "neutral",
};

const money = (kobo) => `₦${((kobo || 0) / 100).toLocaleString("en-NG")}`;

export default function SubscriptionPanel() {
  const { data, isLoading, error } = useEntitlement();

  return (
    <Panel title="Subscription & modules">
      <div className="space-y-3 p-4">
        {isLoading ? (
          <p className="text-[12px] text-muted-foreground">Loading subscription…</p>
        ) : error ? (
          <ErrorNote error={error} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-[14px] font-semibold">
                {data.managed ? data.planName : "No subscription record"}
              </span>
              <StatusPill tone={TONE[data.status] || "neutral"}>{data.status}</StatusPill>
              {data.managed && data.periodEnd && (
                <span className="text-[11.5px] text-muted-foreground">
                  {data.status === "trialing" ? "Trial ends" : "Renews"} {formatDateTime(data.periodEnd)}
                </span>
              )}
              {data.daysRemaining !== null && data.daysRemaining >= 0 && data.allowsWrites && (
                <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {data.daysRemaining} days left
                </span>
              )}
            </div>

            {data.message && (
              <p
                className={
                  data.readOnly
                    ? "rounded-lg border border-[hsl(var(--critical))]/25 bg-[hsl(var(--critical))]/[0.06] px-3 py-2 text-[11.5px] leading-relaxed text-[hsl(var(--critical))]"
                    : "rounded-lg border border-[hsl(var(--warning))]/25 bg-[hsl(var(--warning))]/[0.06] px-3 py-2 text-[11.5px] leading-relaxed text-[hsl(var(--warning))]"
                }
              >
                {data.message}
              </p>
            )}

            {data.managed && data.readOnly && data.graceEndsAt && (
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Read-only since {formatDateTime(data.graceEndsAt)}
              </p>
            )}

            {!data.managed && (
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                This facility has no subscription record, so every module on the facility record is
                enabled. The platform operator assigns a plan.
              </p>
            )}

            <div>
              <p className="mb-1.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Modules included
              </p>
              <div className="flex flex-wrap gap-1.5">
                {data.modules.length ? (
                  data.modules.map((key) => (
                    <span
                      key={key}
                      className="rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-medium text-primary"
                    >
                      {MODULES.find((m) => m.key === key)?.label || key}
                    </span>
                  ))
                ) : (
                  <span className="text-[11.5px] text-muted-foreground">None</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Branches
                </p>
                <p className="mt-1 text-[13px] font-medium tnum">
                  {data.usage.branches}
                  {data.limits.branches ? ` / ${data.limits.branches}` : ""}
                </p>
              </div>
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Staff accounts
                </p>
                <p className="mt-1 text-[13px] font-medium tnum">
                  {data.usage.staff}
                  {data.limits.staff ? ` / ${data.limits.staff}` : ""}
                </p>
              </div>
              {data.plan && (
                <div>
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                    Plan price
                  </p>
                  <p className="mt-1 text-[13px] font-medium tnum">
                    {money(data.plan.price_kobo)} / {data.plan.billing_period}
                  </p>
                </div>
              )}
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
                  Changes
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  Ask the platform operator to renew, change the plan or add a module. Card renewal
                  appears on the Subscription page once online payments are enabled.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}