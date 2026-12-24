import { formatTokens } from "@workspace/usage/format";
import { buildHeatmapLayout } from "@workspace/usage/heatmap-layout";
import {
  type BestDay,
  type DayContribution,
  HIGH_USAGE_TOKENS,
} from "@workspace/usage/types";
import { eachDayOfInterval, format } from "date-fns";
import { Suspense } from "react";
import {
  type HeatmapYear,
  UsageHeatmapClient,
  UsageHeatmapFallback,
} from "./usage-heatmap.client";
import { UsageHighDays } from "./usage-high-days";
import { UsageSection } from "./usage-section";

interface UsageHeatmapProps {
  /** All-time busiest day, marked in the year that contains it. */
  bestDay: BestDay | null;
  className?: string;
  contributions: DayContribution[];
  /** All-time days that reached 1B, biggest first. */
  highUsageDays: BestDay[];
  /** Registry slug → display name, for the per-day model rows. */
  modelDisplayNames: Record<string, string>;
}

function emptyDay(date: string): DayContribution {
  return {
    date,
    totals: { tokens: 0, cost: 0, messages: 0 },
    intensity: 0,
    tokenBreakdown: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
    },
    agents: [],
    models: [],
  };
}

/**
 * Expand a year's sparse days into every calendar day from 1 Jan to 31 Dec,
 * filling the gaps (before the data starts, and after the latest day) with
 * zero-activity cells. This keeps every year a full 52–53 week grid so it spans
 * the section's full width regardless of how much of the year is covered.
 */
function fullYear(year: string, days: DayContribution[]): DayContribution[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const yearNumber = Number(year);
  return eachDayOfInterval({
    start: new Date(yearNumber, 0, 1),
    end: new Date(yearNumber, 11, 31),
  }).map((date) => {
    const key = format(date, "yyyy-MM-dd");
    return byDate.get(key) ?? emptyDay(key);
  });
}

/**
 * Server component: the section shell plus the per-year layout for the contribution
 * heatmap. Contributions are bucketed by calendar year, padded to the full year,
 * and each year gets its own pure, serializable `buildHeatmapLayout` result, so
 * the client only switches between ready-made grids. Years are newest-first.
 */
export function UsageHeatmap({
  bestDay,
  className,
  contributions,
  highUsageDays,
  modelDisplayNames,
}: Readonly<UsageHeatmapProps>) {
  const byYear = new Map<string, DayContribution[]>();
  for (const day of contributions) {
    const year = day.date.slice(0, 4);
    const bucket = byYear.get(year);
    if (bucket) {
      bucket.push(day);
    } else {
      byYear.set(year, [day]);
    }
  }

  const years: HeatmapYear[] = [...byYear.entries()]
    .map(([year, days]) => ({
      year,
      layout: buildHeatmapLayout(fullYear(year, days)),
    }))
    .sort((a, b) => b.year.localeCompare(a.year));

  return (
    <UsageSection
      className={className}
      description={`Tokens per day across all my agents. The dashed line marks ${formatTokens(HIGH_USAGE_TOKENS)}.`}
      id="activity"
      title="Activity"
    >
      {years.length === 0 ? (
        <p className="text-muted text-sm">No activity yet.</p>
      ) : (
        <Suspense
          fallback={
            <UsageHeatmapFallback
              bestDay={bestDay}
              modelDisplayNames={modelDisplayNames}
              years={years}
            />
          }
        >
          <UsageHeatmapClient
            bestDay={bestDay}
            modelDisplayNames={modelDisplayNames}
            years={years}
          />
        </Suspense>
      )}
      <UsageHighDays days={highUsageDays} />
    </UsageSection>
  );
}
