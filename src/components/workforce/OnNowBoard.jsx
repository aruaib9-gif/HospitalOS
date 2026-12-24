import { Users } from "lucide-react";
import Empty from "@/components/ui-kit/Empty";
import StatusPill from "@/components/ui-kit/StatusPill";

const KIND_TONE = { day: "success", evening: "warning", night: "primary", call: "info", post_call: "neutral" };

export default function OnNowBoard({ data, isLoading }) {
  if (isLoading) {
    return <p className="px-5 py-8 text-center text-[12px] text-muted-foreground">Loading coverage…</p>;
  }
  const units = (data?.units || []).filter((g) => g.people.length);
  if (!units.length) {
    return (
      <Empty
        icon={Users}
        title="Nobody is clocked on to a shift right now"
        hint="Published shifts appear here for the hours they run, with the ward and the role covering it."
      />
    );
  }

  return (
    <div className="divide-y divide-border">
      {units.map(({ unit, people }) => (
        <div key={unit.id} className="px-5 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-heading text-[12.5px] font-semibold">{unit.name}</p>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              {people.length} on duty
            </span>
          </div>
          <ul className="mt-2 space-y-1">
            {people.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 text-[12px]">
                <StatusPill tone={KIND_TONE[a.kind] || "neutral"}>{a.shift_code}</StatusPill>
                <span className="font-medium">{a.staff_name}</span>
                <span className="text-muted-foreground">{a.staff_role.replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">· {a.shift_name}</span>
                <span className="ml-auto font-mono text-[10.5px] text-muted-foreground">
                  {a.ends_in_minutes != null ? `${a.ends_in_minutes} min left` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}