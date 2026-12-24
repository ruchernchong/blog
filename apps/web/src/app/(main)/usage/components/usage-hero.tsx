import {
  formatCurrencyCompact,
  formatNumber,
  formatTokens,
} from "@workspace/usage/format";
import type { UsageNarrativePart } from "@workspace/usage/narrative";
import { HIGH_USAGE_TOKENS, type UsageSummary } from "@workspace/usage/types";
import { format, parseISO } from "date-fns";
import type { ReactNode } from "react";

interface UsageHeroProps {
  summary: UsageSummary;
  /** Generated summary sentence parts, or null when there is no usage yet. */
  narrative: UsageNarrativePart[] | null;
  /** Last-updated stamp, rendered next to the eyebrow. */
  lastUpdated?: ReactNode;
}

/**
 * Editorial opener for `/usage`: the generated one-sentence story set large,
 * then the figures the sentence leaves out. Each carries a note that says what
 * it is measured against, so none needs a paragraph of explanation.
 */
export function UsageHero({
  summary,
  narrative,
  lastUpdated,
}: Readonly<UsageHeroProps>) {
  const { activeDays, agents, bestDay, highUsageDays, models, totalCost } =
    summary;
  const figures = [
    {
      label: "API equivalent",
      value: formatCurrencyCompact(totalCost),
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
      value: formatNumber(highUsageDays),
      note: `Of ${formatNumber(activeDays)} active ${activeDays === 1 ? "day" : "days"}`,
    },
    {
      label: "Models",
      value: formatNumber(models.length),
      note: `Across ${formatNumber(agents.length)} ${agents.length === 1 ? "agent" : "agents"}`,
    },
  ];

  return (
    <header className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-mono font-semibold text-accent text-xs uppercase tracking-widest">
            Usage
          </h1>
          {lastUpdated}
        </div>
        <p className="max-w-5xl text-balance font-bold text-3xl tracking-tighter sm:text-5xl">
          {narrative ? streamNarrative(narrative) : "No usage recorded yet."}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-6 border-border border-t pt-6 lg:grid-cols-4">
        {figures.map((figure) => (
          <div className="flex flex-col gap-2" key={figure.label}>
            <dt className="font-medium text-muted text-xs uppercase tracking-wider">
              {figure.label}
            </dt>
            <dd className="font-bold text-3xl tracking-tighter sm:text-5xl">
              {figure.value}
            </dd>
            <dd className="text-muted text-sm">{figure.note}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

/**
 * When the last word starts blurring in, in milliseconds. Its 400ms
 * `animate-stream-in` fade (see `globals.css`) lands the narrative at ~1.2s.
 */
const STREAM_SPREAD_MS = 800;

/**
 * Splits the narrative into words that blur in one after another, like a model
 * streaming its reply. Pure CSS, so the full sentence is still in the HTML and
 * reduced-motion users see it straight away.
 */
function streamNarrative(parts: UsageNarrativePart[]) {
  const words = parts.map((part) => part.text.split(/(\s+)/));
  const stagger =
    STREAM_SPREAD_MS /
    Math.max(1, words.flat().filter((word) => word.trim()).length - 1);
  let wordIndex = 0;
  // Offset into the sentence. Unique among siblings for a fixed narrative.
  let offset = 0;

  return parts.map((part, partIndex) => {
    const partKey = offset;
    const content = words[partIndex].map((word) => {
      const tokenKey = offset;
      offset += word.length;
      if (!word.trim()) return word;
      const delay = wordIndex++ * stagger;
      return (
        <span
          className="motion-safe:animate-stream-in"
          key={tokenKey}
          style={{ animationDelay: `${Math.round(delay)}ms` }}
        >
          {word}
        </span>
      );
    });
    if (part.text.length === 0) offset += 1;

    return (
      <span
        className={part.highlight ? "text-accent" : undefined}
        key={partKey}
      >
        {content}
      </span>
    );
  });
}
