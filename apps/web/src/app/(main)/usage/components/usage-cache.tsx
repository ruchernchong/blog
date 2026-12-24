import type { Cost, TokenBreakdown } from "@workspace/usage/types";
import { UsageCacheSummary } from "./usage-cache-summary";
import { UsageSection } from "./usage-section";
import { UsageTokenMix } from "./usage-token-mix";

interface UsageCacheProps {
  className?: string;
  tokenMix: TokenBreakdown;
  /** All-time savings from caching; null when nothing was priced. */
  cacheSavings: Cost;
}

/** What caching saved, and the token mix that explains it. */
export function UsageCache({
  className,
  tokenMix,
  cacheSavings,
}: Readonly<UsageCacheProps>) {
  return (
    <UsageSection className={className} id="cache" title="Cache">
      <UsageCacheSummary cacheSavings={cacheSavings} tokenMix={tokenMix} />
      <UsageTokenMix tokenMix={tokenMix} />
    </UsageSection>
  );
}
