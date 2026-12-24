import type {
  Cost,
  EffortSummary,
  TokenBreakdown,
} from "@workspace/usage/types";
import { UsageCacheSummary } from "./usage-cache-summary";
import { UsageEffortLevels } from "./usage-effort-levels";
import { UsageSection } from "./usage-section";
import { UsageTokenMix } from "./usage-token-mix";

interface UsageCacheEffortProps {
  tokenMix: TokenBreakdown;
  /** All-time savings from caching; null when nothing was priced. */
  cacheSavings: Cost;
  effort: EffortSummary | null;
}

/**
 * "Cache & effort": what caching saved and the token mix that explains it,
 * next to the effort distribution.
 */
export function UsageCacheEffort({
  tokenMix,
  cacheSavings,
  effort,
}: Readonly<UsageCacheEffortProps>) {
  return (
    <UsageSection
      description="Prompt tokens served from cache, what that saved against the full input price, and how hard I pushed the models."
      id="cache"
      title="Cache & effort"
    >
      <div className="grid gap-12 lg:grid-cols-2">
        <div className="flex flex-col gap-8">
          <UsageCacheSummary cacheSavings={cacheSavings} tokenMix={tokenMix} />
          <UsageTokenMix tokenMix={tokenMix} />
        </div>
        {effort ? <UsageEffortLevels effort={effort} /> : null}
      </div>
    </UsageSection>
  );
}
