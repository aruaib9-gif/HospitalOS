import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Panel from "@/components/ui-kit/Panel";

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export default function FlowTrend({ rows }) {
  if (rows.length < 2) return null;
  return (
    <Panel title="Average wait, last 14 days" bodyClassName="p-5">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="date" tickFormatter={day} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
          <YAxis unit=" min" width={60} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip labelFormatter={day} formatter={(value) => [`${value} min`, "Average wait"]} />
          <Bar dataKey="wait" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </Panel>
  );
}
