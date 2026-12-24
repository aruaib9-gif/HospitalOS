"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import PageHeader from "@/components/ui-kit/PageHeader";
import Panel from "@/components/ui-kit/Panel";
import Empty from "@/components/ui-kit/Empty";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import BreakGlassRow from "@/components/privacy/BreakGlassRow";
import { useBreakGlass } from "@/lib/hospital/queries";
import { cn } from "@/lib/utils";


const FILTERS = [
  { key: "pending", label: "Pending" },
  { key: "justified", label: "Justified" },
  { key: "not_justified", label: "Not justified" },
  { key: "all", label: "All" },
];

function PrivacyPage() {
  const [status, setStatus] = useState("pending");
  const { data, isLoading, error } = useBreakGlass(status);
  const items = data?.items || [];

  return (
    <div className="mx-auto w-full max-w-[1000px] space-y-6 px-5 py-7">
      <PageHeader
        eyebrow="Privacy"
        title="Break-glass reviews"
        description="Every emergency override of a restricted record, with the stated reason and the exact window. A review is due within 24 hours."
      />

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            onClick={() => setStatus(filter.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors",
              status === filter.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <Panel title="Events" meta={items.length ? `${items.length}` : undefined}>
        {isLoading ? (
          <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">Loading events…</p>
        ) : error ? (
          <div className="p-4">
            <ErrorNote error={error} />
          </div>
        ) : items.length ? (
          <ul>
            {items.map((event) => (
              <BreakGlassRow key={event.id} event={event} />
            ))}
          </ul>
        ) : (
          <Empty
            icon={ShieldCheck}
            title="Nothing to review"
            hint="No break-glass access in this state. That is the expected state."
          />
        )}
      </Panel>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <title>Privacy reviews · HospitalOS</title>
      <PrivacyPage />
    </>
  );
}
