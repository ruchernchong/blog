import { formatCurrencyCompact, formatShare } from "@workspace/usage/format";
import { deriveModelCharacter } from "@workspace/usage/model-character";
import type { Cost, TokenBreakdown } from "@workspace/usage/types";

interface UsageCacheSummaryProps {
  tokenMix: TokenBreakdown;
  /** All-time savings from caching; null when nothing was priced. */
  cacheSavings: Cost;
}

/** All-time savings from prompt caching, and the hit rate behind them. */
export function UsageCacheSummary({
  tokenMix,
  cacheSavings,
}: Readonly<UsageCacheSummaryProps>) {
  const { cacheHitRate } = deriveModelCharacter({ tokenBreakdown: tokenMix });

  const figures = [
    {
      label: "Saved by caching",
      value:
        cacheSavings === null ? "N.A." : formatCurrencyCompact(cacheSavings),
    },
    {
      label: "Cache hit rate",
      value: cacheHitRate === null ? "–" : formatShare(cacheHitRate),
    },
  ];

  return (
    <dl className="grid grid-cols-2 gap-6">
      {figures.map((figure) => (
        <div className="flex flex-col gap-2" key={figure.label}>
          <dt className="font-medium text-muted text-xs uppercase tracking-wider">
            {figure.label}
          </dt>
          <dd className="font-bold text-3xl tracking-tighter sm:text-4xl">
            {figure.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
