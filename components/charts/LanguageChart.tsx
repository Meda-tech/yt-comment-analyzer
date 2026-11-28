"use client";

import { Bar, BarChart, LabelList, Tooltip, XAxis, YAxis } from "recharts";
import { CHART } from "@/lib/chart-colors";
import type { LanguageCounts } from "@/lib/types";
import { useElementWidth } from "./useElementWidth";

const LABELS: Record<keyof LanguageCounts, string> = {
  english: "English",
  hindi: "Hindi",
  hinglish: "Hinglish",
  other: "Other",
};

/** Language mix as horizontal bars, largest first, percentage at each tip. */
export function LanguageChart({ pct }: { pct: LanguageCounts }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const data = (Object.keys(LABELS) as (keyof LanguageCounts)[])
    .map((k) => ({ label: LABELS[k], value: pct[k] }))
    .sort((a, b) => b.value - a.value);

  return (
    <figure className="m-0">
      {/* Fixed pixel size from the measured width (not ResponsiveContainer), so printing doesn't blank it. */}
      <div ref={ref} style={{ minHeight: data.length * 34 + 8 }} aria-hidden="true">
        {width > 0 && (
          <BarChart
            width={width}
            height={data.length * 34 + 8}
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 44, bottom: 4, left: 0 }}
            barSize={16}
          >
            <XAxis type="number" domain={[0, 100]} hide />
            <YAxis
              type="category"
              dataKey="label"
              width={76}
              tickLine={false}
              axisLine={false}
              tick={{ fill: CHART.ink, fontSize: 13 }}
            />
            <Tooltip
              cursor={{ fill: CHART.grid, fillOpacity: 0.6 }}
              formatter={(v) => [`${v}%`, "Share of comments"]}
              contentStyle={{ borderRadius: 8, borderColor: CHART.grid, fontSize: 13 }}
            />
            <Bar dataKey="value" fill={CHART.series} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="value" position="right" formatter={(v) => `${v}%`} fill={CHART.axis} fontSize={12} />
            </Bar>
          </BarChart>
        )}
      </div>
      <figcaption className="sr-only">
        Languages: {data.map((d) => `${d.label} ${d.value}%`).join(", ")}
      </figcaption>
    </figure>
  );
}
