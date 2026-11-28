"use client";

import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from "recharts";
import { CHART } from "@/lib/chart-colors";
import { fmtInt } from "@/lib/format";
import type { RankedItem } from "@/lib/types";
import { useElementWidth } from "./useElementWidth";

interface Datum {
  id: string;
  label: string;
  score: number;
  mentions: number;
  likes: number;
}

const ROW = 34;

/**
 * Horizontal bars of the top requested topics, in rank order. Bar length is
 * the ranking score (mentions weighted by likes and replies), so the bars
 * always shrink from top to bottom; the tooltip shows the plain counts.
 */
export function TopicsChart({ items, max = 10 }: { items: RankedItem[]; max?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const data: Datum[] = items.slice(0, max).map((t) => ({
    id: t.id,
    label: t.label,
    score: Number(t.score.toFixed(1)),
    mentions: t.mentions,
    likes: t.likes,
  }));
  if (data.length === 0) return null;
  const height = data.length * ROW + 36;

  // Give labels about 40% of the width, within sensible bounds.
  const labelWidth = Math.round(Math.min(260, Math.max(120, width * 0.4)));
  const maxChars = Math.floor(labelWidth / 7);

  return (
    <figure className="m-0">
      {/* Fixed pixel size from the measured width (not ResponsiveContainer), so printing doesn't blank it. */}
      <div ref={ref} style={{ minHeight: height }} aria-hidden="true">
        {width > 0 && (
            <BarChart
              width={width}
              height={height}
              data={data}
              layout="vertical"
              margin={{ top: 4, right: 48, bottom: 4, left: 0 }}
              barSize={18}
            >
              <CartesianGrid horizontal={false} stroke={CHART.grid} />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                tick={{ fill: CHART.axis, fontSize: 12 }}
                allowDecimals={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={labelWidth}
                tickLine={false}
                axisLine={false}
                interval={0}
                tick={{ fill: CHART.ink, fontSize: 13 }}
                tickFormatter={(v: string) => (v.length > maxChars ? `${v.slice(0, maxChars - 1)}…` : v)}
              />
              <Tooltip cursor={{ fill: CHART.grid, fillOpacity: 0.6 }} content={<TopicTooltip />} />
              <Bar dataKey="score" fill={CHART.series} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                <LabelList dataKey="mentions" position="right" fill={CHART.axis} fontSize={12} />
              </Bar>
            </BarChart>
        )}
      </div>
      <figcaption className="mt-2 text-sm text-muted">
        Bar length is weighted mentions: each comment counts more when it has more likes and replies. The number at the
        end of each bar is the plain mention count.
      </figcaption>
    </figure>
  );
}

function TopicTooltip({ active, payload }: { active?: boolean; payload?: { payload: Datum }[] }) {
  const d = active ? payload?.[0]?.payload : undefined;
  if (!d) return null;
  return (
    <div className="max-w-xs rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-sm">
      <p className="font-medium text-ink">{d.label}</p>
      <p className="tabular mt-0.5 text-muted">
        {fmtInt(d.mentions)} mentions, {fmtInt(d.likes)} likes
      </p>
    </div>
  );
}
