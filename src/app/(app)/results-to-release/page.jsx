"use client";

import HeldResultRow from "@/components/portal-desk/HeldResultRow";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import { useHeldResults } from "@/lib/portal/usePortal";

function HeldResultsPage() {
  const { data, error } = useHeldResults();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Results to release" description="The patient knows a result will be discussed, but not which test. They see the result only after you release it." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <Panel title="Waiting for you" meta={data.items.length ? String(data.items.length) : ""}>
          {data.items.length === 0 && <p className="px-5 py-4 text-[13px] text-muted-foreground">Nothing is waiting.</p>}
          <ul className="divide-y divide-border">
            {data.items.map((item) => (
              <HeldResultRow key={`${item.id}-${item.version}`} item={item} />
            ))}
          </ul>
          {data.hidden > 0 && <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">{data.hidden} more from restricted records or other branches. Open the patient&apos;s record to release them.</p>}
        </Panel>
      )}
    </div>
  );
}

export default HeldResultsPage;
