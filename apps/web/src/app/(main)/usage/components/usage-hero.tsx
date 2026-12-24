import {
  formatCurrencyCompact,
  formatNumber,
  formatTokens,
} from "@workspace/usage/format";
import { HIGH_USAGE_TOKENS, type UsageSummary } from "@workspace/usage/types";
import { format, parseISO } from "date-fns";
import type { ReactNode } from "react";

interface UsageHeroProps {
  summary: UsageSummary;
  /** Last-updated stamp, rendered next to the title. */
  lastUpdated?: ReactNode;
}

/**
 * Page title over one row of all-time figures. Kept short so Activity
 * and the Explorer start high on the page. Each figure's note says what it is
 * measured against.
 */
export function UsageHero({ summary, lastUpdated }: Readonly<UsageHeroProps>) {
  const { activeDays, agents, bestDay, highUsageDays, models } = summary;
  const figures = [
    {
      label: "Tokens",
      value: formatTokens(summary.totalTokens),
      note: "All time",
    },
    {
      label: "API equivalent",
      value: formatCurrencyCompact(summary.totalCost),
      note: "At list prices, not what I paid",
    },
    ...(bestDay
      ? [
          {
            label: "Busiest day",
            value: formatTokens(bestDay.tokens),
            note: `Tokens on ${format(parseISO(bestDay.date), "d MMM yyyy")}`,
          },
        ]
      : []),
    {
      label: `${formatTokens(HIGH_USAGE_TOKENS)}+ token days`,
      value: formatNumber(highUsageDays.length),
      note: `Of ${formatNumber(activeDays)} active ${activeDays === 1 ? "day" : "days"}`,
    },
    {
      label: "Models",
      value: formatNumber(models.length),
      note: `Across ${formatNumber(agents.length)} ${agents.length === 1 ? "agent" : "agents"}`,
    },
  ];

  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-bold text-3xl tracking-tighter">Usage</h1>
        {lastUpdated}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-border border-t pt-4 sm:grid-cols-3 lg:grid-cols-5">
        {figures.map((figure) => (
          <div className="flex flex-col" key={figure.label}>
            <dt className="font-medium text-muted text-xs uppercase tracking-wider">
              {figure.label}
            </dt>
            <dd className="font-bold text-2xl tracking-tighter sm:text-3xl">
              {figure.value}
            </dd>
            <dd className="text-muted text-xs">{figure.note}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
