import { formatDateTime } from "@/lib/hospital/format";

const W = 300;
const H = 90;

// A light line drawn by hand: a chart library would double the page size on 3G.
export default function TrendChart({ points, unit }) {
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const x = (i) => 8 + (i * (W - 16)) / (points.length - 1);
  const y = (v) => H - 12 - ((v - low) / span) * (H - 24);
  return (
    <figure className="mt-4">
      <figcaption className="text-[15px] font-medium">Your results over time</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full text-primary" aria-hidden="true">
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2" />
        {points.map((p, i) => (
          <circle key={p.at} cx={x(i)} cy={y(p.value)} r="4" fill="currentColor" />
        ))}
      </svg>
      <ul className="text-[14px] text-muted-foreground">
        {points.map((p) => (
          <li key={p.at} className="flex justify-between">
            <span>{formatDateTime(p.at)}</span>
            <span className="tnum">
              {p.value} {unit}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
