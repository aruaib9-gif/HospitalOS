import Panel from "@/components/ui-kit/Panel";
import { cn } from "@/lib/utils";

const shade = (wait) => {
  if (wait === undefined) return "bg-muted/40";
  if (wait < 15) return "bg-primary/10";
  if (wait < 30) return "bg-primary/25";
  if (wait < 60) return "bg-[hsl(var(--warning))]/35";
  return "bg-[hsl(var(--critical))]/80 text-white";
};

export default function FlowHeatmap({ rows }) {
  if (!rows.length) return null;
  const used = rows.flatMap((r) => Object.keys(r.hours).map(Number));
  const first = Math.min(...used);
  const hours = Array.from({ length: Math.max(...used) - first + 1 }, (_, i) => first + i);

  return (
    <Panel title="Where patients waited longest" bodyClassName="overflow-x-auto p-5">
      <p className="mb-3 text-[12.5px] text-muted-foreground">Average wait in minutes, by the hour patients were called.</p>
      <table className="text-[12.5px] tnum">
        <thead>
          <tr>
            <th className="sr-only">Service</th>
            {hours.map((h) => (
              <th key={h} className="px-1 pb-1.5 font-normal text-muted-foreground">
                {String(h).padStart(2, "0")}:00
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.service}>
              <th className="whitespace-nowrap pr-4 text-left font-medium">{r.service}</th>
              {hours.map((h) => (
                <td key={h} className="p-0.5">
                  <span className={cn("grid h-9 w-14 place-items-center rounded-md", shade(r.hours[h]))}>{r.hours[h] ?? ""}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
