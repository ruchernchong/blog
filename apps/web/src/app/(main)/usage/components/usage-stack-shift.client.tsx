"use client";

import type { WeeklyShareRow } from "@workspace/usage/weekly-insights";
import { useQueryStates } from "nuqs";
import {
  type UsageStackRange,
  type UsageStackView,
  usageParsers,
} from "../searchParams";
import { StackShiftChartClient } from "./stack-shift-chart.client";
import type { SeriesMeta } from "./usage-series";
import { UsageToggle } from "./usage-toggle.client";

/** Chart rows and legend for each range, precomputed on the server. */
export type StackShiftView = Record<
  UsageStackRange,
  { rows: WeeklyShareRow[]; series: SeriesMeta[] }
>;

interface UsageStackShiftClientProps {
  views: Record<UsageStackView, StackShiftView>;
}

const sharePercent = new Intl.NumberFormat("en-SG", {
  maximumFractionDigits: 1,
  style: "percent",
});

interface UsageStackShiftViewProps extends UsageStackShiftClientProps {
  view: UsageStackView;
  range: UsageStackRange;
  onViewChange?: (view: UsageStackView) => void;
  onRangeChange?: (range: UsageStackRange) => void;
}

function UsageStackShiftView({
  views,
  view,
  range,
  onViewChange,
  onRangeChange,
}: Readonly<UsageStackShiftViewProps>) {
  const active = views[view][range];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <UsageToggle<UsageStackView>
          label="Split by"
          onChange={(next) => onViewChange?.(next)}
          options={[
            { value: "model", label: "Models" },
            { value: "agent", label: "Agents" },
          ]}
          value={view}
        />
        <UsageToggle<UsageStackRange>
          label="Range"
          onChange={(next) => onRangeChange?.(next)}
          options={[
            { value: "3m", label: "3 months" },
            { value: "6m", label: "6 months" },
            { value: "all", label: "All time" },
          ]}
          value={range}
        />
      </div>
      <p className="sr-only">
        Weekly share chart. The legend below lists each series with its share of
        tokens in the chosen range; per-model figures are in the Explorer table.
      </p>
      <StackShiftChartClient rows={active.rows} series={active.series} />
      <ul className="flex flex-wrap gap-4">
        {active.series.map((entry) => (
          <li className="flex items-center gap-2 text-sm" key={entry.key}>
            <span
              aria-hidden="true"
              className="size-3 shrink-0 rounded-sm"
              style={{ backgroundColor: entry.color }}
            />
            <span>{entry.label}</span>
            <span className="text-muted tabular-nums">
              {entry.share < 0.0005
                ? "<0.1%"
                : sharePercent.format(entry.share)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Model/agent switch plus a legend that doubles as the chart's labels: every
 * series is named with its share of the range, so identity never rests on
 * colour.
 */
export function UsageStackShiftClient(
  props: Readonly<UsageStackShiftClientProps>,
) {
  const [{ stack, range }, setState] = useQueryStates(
    { stack: usageParsers.stack, range: usageParsers.range },
    { history: "replace" },
  );

  return (
    <UsageStackShiftView
      {...props}
      onRangeChange={(next) => setState({ range: next })}
      onViewChange={(next) => setState({ stack: next })}
      range={range}
      view={stack}
    />
  );
}

/** Suspense fallback: the default split, prerendered before the URL is readable. */
export function UsageStackShiftFallback(
  props: Readonly<UsageStackShiftClientProps>,
) {
  return (
    <UsageStackShiftView
      {...props}
      range={usageParsers.range.defaultValue}
      view={usageParsers.stack.defaultValue}
    />
  );
}
