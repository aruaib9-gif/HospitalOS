import { useState } from "react";
import Link from "next/link";
import More from "@/components/portal-desk/service/More";
import Tabs from "@/components/portal-desk/service/Tabs";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";
import { longDay } from "@/lib/portal/dates";
import { REQUEST_KINDS, REQUEST_STATUS } from "@/lib/portal/serviceCore";
import { useRequests } from "@/lib/portal/useService";
import { cn } from "@/lib/utils";
import SelectField from "@/components/ui/select-field";

export default function RequestList() {
  const [filters, setFilters] = useState({ view: "open", kind: "", mine: false });
  const set = (key) => (value) => setFilters((prev) => ({ ...prev, [key]: value }));
  const query = useRequests(filters);
  const { data, error } = query;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Show" value={filters.view} onChange={set("view")} options={[["open", "Open"], ["late", "Overdue", data?.late], ["done", "Finished"]]} />
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={filters.mine} onChange={(event) => set("mine")(event.target.checked)} />
            Only mine
          </label>
          <SelectField aria-label="Type" className={cn(inputClass, "w-auto")} value={filters.kind} onChange={(event) => set("kind")(event.target.value)}>
            <option value="">Any type</option>
            {Object.entries(REQUEST_KINDS).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      <ErrorNote error={error} />
      {!data && !error && <div className="h-48 animate-pulse rounded-xl bg-muted" />}
      {data && (
        <Panel>
          {data.items.length === 0 && <p className="px-5 py-6 text-[13px] text-muted-foreground">Nothing here.</p>}
          <ul className="divide-y divide-border">
            {data.items.map((r) => (
              <li key={r.id}>
                <Link href={`/data-requests/${r.id}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 py-3.5 text-[13px] hover:bg-muted/60">
                  <span>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{REQUEST_KINDS[r.kind].label}</span>
                      {r.late && <StatusPill tone="danger">Past the legal date</StatusPill>}
                    </span>
                    <span className="block">From {r.who}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      {r.reference}. {r.owner ? `Owner: ${r.owner}` : "No owner"}
                      {r.clinician && `. With ${r.clinician}`}
                    </span>
                  </span>
                  <span className="text-right text-[12px] text-muted-foreground">
                    <span className="block text-[13px] text-foreground">{REQUEST_STATUS[r.status]}</span>
                    {!["completed", "refused", "ready"].includes(r.status) && `Due ${longDay(r.due_on)}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <More query={query} />
        </Panel>
      )}
    </div>
  );
}
