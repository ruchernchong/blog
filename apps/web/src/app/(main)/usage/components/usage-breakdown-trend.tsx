"use client";

import { BarChart } from "@heroui-pro/react/bar-chart";
import { formatTokens } from "@workspace/usage/format";
import { format, parseISO } from "date-fns";
import { useCallback, useState } from "react";
import type { BreakdownTrend } from "./usage-breakdown-rows";

const formatDay = (date: string | number) =>
  format(parseISO(String(date)), "d MMM");

/**
 * Tokens per day for the rows in the Explorer, stacked. It fills the height its
 * parent has left, so a short table ends level with the views beside it. The
 * legend's totals say in text what the bars show.
 */
export function UsageBreakdownTrend({
  trend: { days, series },
}: Readonly<{ trend: BreakdownTrend }>) {
  // The chart needs its height in pixels. It stays 0 while the parent is
  // hidden, below `xl`, so nothing is drawn there.
  const [height, setHeight] = useState(0);
  const measure = useCallback((element: HTMLElement) => {
    const observer = new ResizeObserver(([entry]) =>
      setHeight(entry.contentRect.height),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const monthStarts = days
    .map(({ date }) => date)
    .filter((date) => date.endsWith("-01"));

  return (
    <div className="flex min-w-0 grow flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h3 className="font-semibold text-base">
          Tokens per day, last 90 days
        </h3>
        <ul
          aria-label="Tokens in the last 90 days"
          className="flex flex-wrap gap-4"
        >
          {series.map(({ key, label, color, tokens }) => (
            <li className="flex items-center gap-2 text-sm" key={key}>
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-sm"
                style={{ backgroundColor: color }}
              />
              <span>{label}</span>
              <span className="text-muted tabular-nums">
                {formatTokens(tokens)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {series.length === 0 ? (
        <p className="text-muted text-sm">No usage in the last 90 days.</p>
      ) : (
        // Out of flow, so the chart takes spare height but never adds any.
        <figure
          aria-label="Tokens per day"
          className="relative min-h-48 grow"
          ref={measure}
        >
          {height > 0 && (
            <BarChart className="absolute inset-0" data={days} height={height}>
              <BarChart.Grid vertical={false} />
              <BarChart.XAxis
                dataKey="date"
                tickFormatter={formatDay}
                tickMargin={8}
                // A short history may hold no month start; Recharts then picks.
                ticks={monthStarts.length > 0 ? monthStarts : undefined}
              />
              <BarChart.YAxis tickFormatter={formatTokens} width={48} />
              {series.map(({ key, label, color }) => (
                <BarChart.Bar
                  dataKey={key}
                  fill={color}
                  isAnimationActive={false}
                  key={key}
                  maxBarSize={24}
                  name={label}
                  stackId="tokens"
                />
              ))}
              <BarChart.Tooltip
                content={
                  <BarChart.TooltipContent
                    labelFormatter={formatDay}
                    valueFormatter={(value) => formatTokens(Number(value))}
                  />
                }
              />
            </BarChart>
          )}
        </figure>
      )}
    </div>
  );
}
