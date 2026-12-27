"use client";

import ExplanationRow from "@/components/portal-desk/ExplanationRow";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import { useExplanations } from "@/lib/portal/usePortal";

function ExplanationsPage() {
  const { data, error } = useExplanations();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 lg:py-10">
      <PageHeader title="Test explanations" description="Short words patients read beside a result. The drafts came with the system and stay hidden until a doctor approves them." />
      <ErrorNote error={error} />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <Panel title="Tests" meta={`${data.items.filter((i) => i.approved).length} of ${data.items.length} approved`}>
          <ul className="divide-y divide-border">
            {data.items.map((item) => (
              <ExplanationRow key={item.key} item={item} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

export default ExplanationsPage;
