import { cn } from "@/lib/utils";

const KIND_BG = {
  day: "bg-[hsl(var(--success))]/12 text-[hsl(var(--success))]",
  evening: "bg-[hsl(var(--warning))]/14 text-[hsl(var(--warning))]",
  night: "bg-primary/12 text-primary",
  call: "bg-[hsl(var(--info))]/12 text-[hsl(var(--info))]",
  post_call: "bg-muted text-muted-foreground",
};

export default function RosterGrid({ dates, staff, assignments, onCellClick, onOpen, editable }) {
  const byCell = new Map();
  for (const a of assignments) {
    const key = `${a.staff_id}|${a.date}`;
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key).push(a);
  }

  const people = staff.filter((p) => assignments.some((a) => a.staff_id === p.id));

  if (!people.length) {
    return (
      <p className="px-5 py-8 text-center text-[12px] text-muted-foreground">
        No shifts yet. Use Auto-suggest to draft a roster that meets the rules, then edit it.
      </p>
    );
  }

  return (
    <div className="max-h-[68vh] overflow-auto">
      <table className="border-collapse text-[11px]">
        <thead className="sticky top-0 z-20 bg-card">
          <tr>
            <th className="sticky left-0 z-30 min-w-[170px] border-b border-r border-border bg-card px-3 py-2 text-left font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
              Staff
            </th>
            {dates.map((d) => (
              <th
                key={d.date}
                className={cn(
                  "min-w-[52px] border-b border-border px-1 py-1.5 text-center font-mono text-[9.5px] uppercase tracking-[0.08em]",
                  d.holiday ? "bg-[hsl(var(--critical))]/8 text-[hsl(var(--critical))]" : d.weekend ? "bg-muted/60 text-muted-foreground" : "text-muted-foreground",
                )}
                title={d.holiday || ""}
              >
                {d.day}
                <span className="block text-[10px] text-foreground/70">{d.date.slice(8)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id} className="hover:bg-muted/30">
              <th className="sticky left-0 z-10 border-b border-r border-border bg-card px-3 py-1.5 text-left font-normal">
                <span className="block text-[12px] font-medium">{person.full_name}</span>
                <span className="block text-[10px] text-muted-foreground">
                  {person.role_key.replace(/_/g, " ")}
                  {person.grade ? ` · ${person.grade}` : ""}
                </span>
              </th>
              {dates.map((d) => {
                const cells = byCell.get(`${person.id}|${d.date}`) || [];
                return (
                  <td
                    key={d.date}
                    className={cn(
                      "border-b border-border/60 p-0.5 text-center align-middle",
                      d.weekend && "bg-muted/30",
                      d.holiday && "bg-[hsl(var(--critical))]/[0.04]",
                    )}
                  >
                    {cells.length ? (
                      <div className="flex flex-col gap-0.5">
                        {cells.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => onOpen?.(a)}
                            className={cn(
                              "w-full rounded px-1 py-0.5 font-mono text-[10px] font-semibold",
                              KIND_BG[a.kind] || KIND_BG.day,
                              a.warnings?.length && "ring-1 ring-[hsl(var(--warning))]",
                            )}
                            title={`${a.shift_name} ${a.shift_code}${a.warnings?.length ? ` — ${a.warnings.join(" ")}` : ""}`}
                          >
                            {a.shift_code}
                          </button>
                        ))}
                      </div>
                    ) : editable ? (
                      <button
                        type="button"
                        onClick={() => onCellClick?.(person, d.date)}
                        className="h-6 w-full rounded text-transparent hover:bg-primary/5 hover:text-muted-foreground"
                        aria-label={`Add a shift for ${person.full_name} on ${d.date}`}
                      >
                        +
                      </button>
                    ) : (
                      <span className="text-muted-foreground/40">·</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}