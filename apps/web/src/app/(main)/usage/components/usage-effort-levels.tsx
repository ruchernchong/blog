import { formatNumber } from "@workspace/usage/format";
import { type EffortSummary, effortLevelLabel } from "@workspace/usage/types";
import { UsageShareList } from "./usage-share-list";

interface UsageEffortLevelsProps {
  effort: EffortSummary;
}

/**
 * All-time session effort distribution. Counts are sessions (dominant effort
 * per session), matching AgentUsage's EffortLevelsView pattern of per-level
 * horizontal percentage rows.
 */
export function UsageEffortLevels({
  effort,
}: Readonly<UsageEffortLevelsProps>) {
  const { levels, classifiedSessionCount, unclassifiedSessionCount } = effort;
  const totalSessions = classifiedSessionCount + unclassifiedSessionCount;
  const caption =
    unclassifiedSessionCount === 0
      ? `All ${formatNumber(classifiedSessionCount)} sessions classified.`
      : `${formatNumber(classifiedSessionCount)} of ${formatNumber(totalSessions)} sessions classified.`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold text-xl">Effort levels</h3>
        <p className="text-muted text-sm">{caption}</p>
      </div>
      <UsageShareList
        shares={levels.map(({ level, sessionCount }) => ({
          key: level,
          label: effortLevelLabel(level),
          value: formatNumber(sessionCount),
          share:
            classifiedSessionCount > 0
              ? sessionCount / classifiedSessionCount
              : 0,
        }))}
      />
    </div>
  );
}
