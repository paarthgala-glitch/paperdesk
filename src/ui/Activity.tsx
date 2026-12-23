import { useId, useState } from "react";

type Point = { label: string; value: number };

function activity(timestamps: number[], daily: boolean): Point[] {
  const today = new Date();
  const year = today.getFullYear(), month = today.getMonth(), day = today.getDate();
  const count = daily ? 7 : 6;
  const bounds = Array.from({ length: count + 1 }, (_, i) =>
    daily ? new Date(year, month, day - count + i + 1) : new Date(year, month - count + i + 1, 1));
  return bounds.slice(0, count).map((start, i) => ({
    label: start.toLocaleDateString(undefined, daily ? { weekday: "short" } : { month: "short" }),
    value: timestamps.filter(t => t >= start.getTime() && t < bounds[i + 1].getTime()).length,
  }));
}

export function Activity({ times }: { times: number[] }) {
  const id = useId();
  const [daily, setDaily] = useState(false);
  const [hovered, setHovered] = useState<number>();
  const points = activity(times, daily);
  const max = Math.max(...points.map(p => p.value));
  const step = Math.max(1, Math.ceil(max / 4));
  const x = (i: number) => 32 + i * 239 / (points.length - 1);
  const y = (value: number) => 171 - value * 34 / step;
  const line = points.map((p, i) => x(i) + "," + y(p.value)).join(" ");
  const index = hovered !== undefined && points[hovered] ? hovered : points.findIndex(p => p.value === max);
  const value = points[index].value;
  const caption = value + (value === 1 ? " entry" : " entries");

  return (
    <section className="card activity">
      <div className="desk-heading">
        <h2>Item activity</h2>
        <select aria-label="Activity period" value={Number(daily)}
          onChange={e => { setDaily(e.target.value === "1"); setHovered(undefined); }}>
          <option value="0">6 months</option>
          <option value="1">7 days</option>
        </select>
      </div>
      <svg viewBox="0 0 292 202" role="img" aria-label={points.map(p => p.label + " " + p.value).join(", ")}
        onMouseLeave={() => setHovered(undefined)}>
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".25" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map(i => (
          <g key={i}>
            <text x="18" y={y(i * step) + 4} textAnchor="end">{i * step}</text>
            <path d={"M26 " + y(i * step) + "h253"} stroke="var(--rule)" strokeDasharray="5 6" />
          </g>
        ))}
        <polygon points={"32,171 " + line + " 271,171"} fill={"url(#" + id + ")"} />
        <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="2" />
        {points.map((p, i) => (
          <g key={p.label}>
            <circle cx={x(i)} cy={y(p.value)} r={index === i ? 3.8 : 2.8} fill="var(--accent)" />
            <text x={x(i)} y="196" textAnchor="middle">{p.label}</text>
            <rect x={x(i) - 119.5 / (points.length - 1)} width={239 / (points.length - 1)} height="202"
              fill="transparent" onPointerMove={() => setHovered(i)} onClick={() => setHovered(i)} />
          </g>
        ))}
        <g transform={"translate(" + Math.max(55, Math.min(237, x(index))) + " " + (y(value) - 33) + ")"} pointerEvents="none">
          <rect x="-48" width="96" height="24" rx="4" fill="var(--surface)" />
          <text textAnchor="middle" y="16">{caption}</text>
        </g>
      </svg>
      <p className="muted">Date saved, notes and highlights</p>
    </section>
  );
}
