import { formatTokens } from "@workspace/usage/format";
import type { TokenBreakdown } from "@workspace/usage/types";
import { UsageShareList } from "./usage-share-list";

interface UsageTokenMixProps {
  tokenMix: TokenBreakdown;
}

const CATEGORIES: { key: keyof TokenBreakdown; label: string }[] = [
  { key: "cacheRead", label: "Cache read" },
  { key: "input", label: "Input" },
  { key: "output", label: "Output" },
  { key: "reasoning", label: "Reasoning" },
  { key: "cacheWrite", label: "Cache write" },
];

/** All-time tokens by category, largest first. */
export function UsageTokenMix({ tokenMix }: Readonly<UsageTokenMixProps>) {
  const total = CATEGORIES.reduce((sum, { key }) => sum + tokenMix[key], 0);
  const shares = CATEGORIES.filter(({ key }) => tokenMix[key] > 0)
    .sort((a, b) => tokenMix[b.key] - tokenMix[a.key])
    .map(({ key, label }) => ({
      key,
      label,
      value: formatTokens(tokenMix[key]),
      share: tokenMix[key] / total,
    }));

  return <UsageShareList label="Tokens by category" shares={shares} />;
}
