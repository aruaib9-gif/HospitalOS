import Empty from "@/components/ui-kit/Empty";
import Panel from "@/components/ui-kit/Panel";
import StatusPill from "@/components/ui-kit/StatusPill";

const TONE = { open: "success", busy: "primary", paused: "warning", closed: "neutral" };
const minutes = (v) => (v === null ? "–" : `${v} min`);

export default function PointReport({ points, isToday }) {
  const headings = [...(isToday ? ["Now", "Waiting"] : []), "Served", "Median wait", "90% waited under", "Median service", "Idle while patients waited", "No-shows", "Estimate accuracy"];
  return (
    <Panel title="Rooms and desks" bodyClassName="overflow-x-auto">
      {!points.length ? (
        <Empty title="No rooms were in use" hint="Rooms appear here once they are set up." />
      ) : (
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="text-left text-[12px] text-muted-foreground">
            <tr>
              <th className="px-5 py-2.5 font-medium">Room</th>
              {headings.map((h) => (
                <th key={h} className="px-3 py-2.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-t border-border tnum">
            {points.map((p) => (
              <tr key={p.id}>
                <td className="px-5 py-2.5 font-medium">
                  {p.name}
                  {p.staff_name && <span className="block text-[12px] font-normal text-muted-foreground">{p.staff_name}</span>}
                </td>
                {isToday && (
                  <>
                    <td className="px-3">
                      <StatusPill tone={TONE[p.status]}>{p.status}</StatusPill>
                    </td>
                    <td className="px-3">{p.waiting}</td>
                  </>
                )}
                <td className="px-3">{p.served}</td>
                <td className="px-3">{minutes(p.wait_median)}</td>
                <td className="px-3">{minutes(p.wait_p90)}</td>
                <td className="px-3">{minutes(p.service_median)}</td>
                <td className="px-3">{minutes(p.idle)}</td>
                <td className="px-3">{p.no_shows}</td>
                <td className="px-3">{p.accuracy === null ? "–" : `${p.accuracy}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
