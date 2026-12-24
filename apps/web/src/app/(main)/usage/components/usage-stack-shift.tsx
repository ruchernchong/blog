import { agentLabel } from "@workspace/usage/narrative";
import type { WeeklySeries, WeeklyShare } from "@workspace/usage/types";
import { toWeeklyShareRows } from "@workspace/usage/weekly-insights";
import { Suspense } from "react";
import type { UsageStackRange } from "../searchParams";
import { UsageSection } from "./usage-section";
import { describeSeries } from "./usage-series";
import {
  type StackShiftView,
  UsageStackShiftClient,
  UsageStackShiftFallback,
} from "./usage-stack-shift.client";

interface UsageStackShiftProps {
  weeklyShare: WeeklyShare;
  modelDisplayNames: Record<string, string>;
}

const RANGE_WEEKS: Record<UsageStackRange, number> = {
  "3m": 13,
  "6m": 26,
  all: Number.POSITIVE_INFINITY,
};

/** Rows and legend for the last few weeks, without series unused in them. */
function toView(
  weeks: string[],
  series: WeeklySeries[],
  labelOf: (key: string) => string,
): StackShiftView {
  const rows = toWeeklyShareRows(weeks, series);
  const inRange = (range: UsageStackRange) => ({
    rows: rows.slice(-RANGE_WEEKS[range]),
    series: describeSeries(series, labelOf, RANGE_WEEKS[range]).filter(
      (entry) => entry.share > 0,
    ),
  });
  return { "3m": inRange("3m"), "6m": inRange("6m"), all: inRange("all") };
}

/** Server shell for "How my stack shifted": shapes both views up front. */
export function UsageStackShift({
  weeklyShare,
  modelDisplayNames,
}: Readonly<UsageStackShiftProps>) {
  const { weeks, models, agents } = weeklyShare;
  const views = {
    model: toView(weeks, models, (key) => modelDisplayNames[key] ?? key),
    agent: toView(weeks, agents, agentLabel),
  };

  return (
    <UsageSection
      description="Each week's tokens split by model or agent, as a share of that week. Gaps are weeks with no usage."
      id="stack"
      title="How my stack shifted"
    >
      {weeks.length === 0 ? (
        <p className="text-muted text-sm">No activity yet.</p>
      ) : (
        <Suspense fallback={<UsageStackShiftFallback views={views} />}>
          <UsageStackShiftClient views={views} />
        </Suspense>
      )}
    </UsageSection>
  );
}
