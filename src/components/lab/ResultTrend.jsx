import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function ResultTrend({ points, low, high, unit }) {
  if (!points || points.length < 2) {
    return (
      <p className="px-5 py-4 text-[12px] text-muted-foreground">
        Two or more released results are needed to draw a trend.
      </p>
    );
  }

  const data = points.map((p) => ({
    label: new Date(p.at).toLocaleDateString("en-GB", {
      timeZone: "Africa/Lagos",
      day: "2-digit",
      month: "short",
    }),
    value: p.value,
  }));

  return (
    <div className="h-[220px] px-2 py-3">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            stroke="hsl(var(--border))"
          />
          <YAxis
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            stroke="hsl(var(--border))"
            width={44}
          />
          <Tooltip
            contentStyle={{
              fontSize: 11,
              borderRadius: 8,
              border: "1px solid hsl(var(--border))",
            }}
            formatter={(value) => [`${value} ${unit || ""}`.trim(), "Result"]}
          />
          {low != null && high != null && (
            <ReferenceArea
              y1={low}
              y2={high}
              fill="hsl(var(--success))"
              fillOpacity={0.08}
              stroke="none"
            />
          )}
          <Line
            type="monotone"
            dataKey="value"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}