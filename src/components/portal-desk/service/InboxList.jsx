import { useState } from "react";
import InboxRow from "@/components/portal-desk/service/InboxRow";
import More from "@/components/portal-desk/service/More";
import Tabs from "@/components/portal-desk/service/Tabs";
import ErrorNote from "@/components/ui-kit/ErrorNote";
import { inputClass } from "@/components/ui-kit/Field";
import Panel from "@/components/ui-kit/Panel";
import { cn } from "@/lib/utils";
import { CATEGORIES } from "@/lib/portal/serviceCore";
import { useInbox } from "@/lib/portal/useService";
import SelectField from "@/components/ui/select-field";

export default function InboxList() {
  const [filters, setFilters] = useState({ view: "waiting", teamId: "", category: "" });
  const set = (key) => (value) => setFilters((prev) => ({ ...prev, [key]: value }));
  const query = useInbox(filters);
  const { data, error } = query;
  const counts = data?.counts || {};
  if (data && !data.teams.length) return <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">You are not in a message team yet. An administrator adds people to teams under Message teams.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Show" value={filters.view} onChange={set("view")} options={[["waiting", "Waiting", counts.waiting], ["priority", "Priority", counts.priority], ["late", "Overdue", counts.late], ["answered", "Answered"], ["done", "Finished"]]} />
        <div className="flex flex-wrap gap-2">
          {data?.teams.length > 1 && (
            <SelectField aria-label="Team" className={cn(inputClass, "w-auto")} value={filters.teamId} onChange={(event) => set("teamId")(event.target.value)}>
              <option value="">All my teams</option>
              {data.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField aria-label="About" className={cn(inputClass, "w-auto")} value={filters.category} onChange={(event) => set("category")(event.target.value)}>
            <option value="">Any subject</option>
            {Object.entries(CATEGORIES).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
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
            {data.items.map((item) => (
              <InboxRow key={item.id} item={item} />
            ))}
          </ul>
          <More query={query} />
        </Panel>
      )}
    </div>
  );
}
