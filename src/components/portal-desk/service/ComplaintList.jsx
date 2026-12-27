import { useState } from "react";
import Link from "next/link";
import More from "@/components/portal-desk/service/More";
import Tabs from "@/components/portal-desk/service/Tabs";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { formatDateTime } from "@/lib/hospital/format";
import { COMPLAINT_ABOUT } from "@/lib/portal/serviceCore";
import { useComplaints } from "@/lib/portal/useService";

const VIEWS = [["open", "Open"], ["received", "New"], ["investigating", "Investigating"], ["responded", "Answered"], ["closed", "Closed"]];

export default function ComplaintList() {
  const [filters, setFilters] = useState({ status: "open", mine: false });
  const query = useComplaints(filters);
  const { data, error } = query;
  const now = Date.now();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Status" options={VIEWS} value={filters.status} onChange={(status) => setFilters((prev) => ({ ...prev, status }))} />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={filters.mine} onChange={(event) => setFilters((prev) => ({ ...prev, mine: event.target.checked }))} />
          Only mine
        </label>
      </div>
      {data?.late > 0 && <p className="text-[13px] font-medium text-[hsl(var(--critical))]">{data.late} past the promised answer date.</p>}
      <ErrorNote error={error} />
      {!data && !error && <div className="h-48 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <Panel>
          {data.items.length === 0 && <p className="px-5 py-6 text-[13px] text-muted-foreground">Nothing here.</p>}
          <ul className="divide-y divide-border">
            {data.items.map((c) => {
              const open = ["received", "investigating"].includes(c.status);
              return (
                <li key={c.id}>
                  <Link href={`/complaints/${c.id}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3.5 text-[13px] hover:bg-muted/60">
                    <span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{c.reference}</span>
                        {c.incident && <StatusPill tone="danger">Safety incident</StatusPill>}
                        {open && Date.parse(c.due_at) < now && <StatusPill tone="warning">Overdue</StatusPill>}
                      </span>
                      <span className="block">
                        {COMPLAINT_ABOUT[c.category]}. From {c.who}
                      </span>
                      <span className="block text-[12px] text-muted-foreground">{c.owner ? `Owner: ${c.owner}` : "No owner"}</span>
                    </span>
                    <span className="text-[12px] text-muted-foreground">{open ? `${c.acknowledged ? "Answer" : "Acknowledge"} by ${formatDateTime(c.due_at)}` : `Sent ${formatDateTime(c.at)}`}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <More query={query} />
        </Panel>
      )}
    </div>
  );
}
