"use client";

import { Cell, Pie, PieChart } from "recharts";
import { CHART } from "@/lib/chart-colors";
import type { SentimentCounts } from "@/lib/types";

const PARTS: { key: keyof SentimentCounts; label: string; color: string }[] = [
  { key: "positive", label: "Positive", color: CHART.positive },
  { key: "neutral", label: "Neutral", color: CHART.neutral },
  { key: "negative", label: "Negative", color: CHART.negative },
];

const SIZE = 168;

/**
 * Sentiment donut with a legend that carries the exact percentages, so the
 * split never depends on reading slice sizes or colour alone.
 */
export function SentimentDonut({ pct }: { pct: SentimentCounts }) {
  const data = PARTS.map((p) => ({ ...p, value: pct[p.key] })).filter((d) => d.value > 0);

  return (
    <figure className="m-0 flex flex-wrap items-center gap-6">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }} aria-hidden="true">
        <PieChart width={SIZE} height={SIZE}>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius={SIZE / 2 - 26}
            outerRadius={SIZE / 2 - 2}
            startAngle={90}
            endAngle={-270}
            stroke={CHART.surface}
            strokeWidth={2}
            isAnimationActive={false}
          >
            {data.map((d) => (
              <Cell key={d.key} fill={d.color} />
            ))}
          </Pie>
        </PieChart>
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="tabular text-2xl font-semibold text-ink">{pct.positive}%</span>
          <span className="text-xs text-muted">positive</span>
        </div>
      </div>
      <figcaption>
        <span className="sr-only">Sentiment: </span>
        <ul className="space-y-1.5">
          {PARTS.map((p) => (
            <li key={p.key} className="flex items-center gap-2.5 text-sm">
              <span aria-hidden="true" className="size-3 shrink-0 rounded-sm" style={{ background: p.color }} />
              <span className="w-16 text-ink">{p.label}</span>
              <span className="tabular font-semibold text-ink">{pct[p.key]}%</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
