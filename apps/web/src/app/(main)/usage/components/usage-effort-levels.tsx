import { formatNumber } from "@workspace/usage/format";
import { type EffortSummary, effortLevelLabel } from "@workspace/usage/types";
import { UsageSection } from "./usage-section";
import { UsageShareList } from "./usage-share-list";

interface UsageEffortLevelsProps {
  className?: string;
  effort: EffortSummary;
}

/**
 * All-time session effort distribution. Counts are sessions (dominant effort
 * per session), matching AgentUsage's EffortLevelsView pattern of per-level
 * horizontal percentage rows.
 */
export function UsageEffortLevels({
  className,
  effort,
}: Readonly<UsageEffortLevelsProps>) {
  const { levels, classifiedSessionCount, unclassifiedSessionCount } = effort;
  const totalSessions = classifiedSessionCount + unclassifiedSessionCount;
  const caption =
    unclassifiedSessionCount === 0
      ? `All ${formatNumber(classifiedSessionCount)} sessions classified.`
      : `${formatNumber(classifiedSessionCount)} of ${formatNumber(totalSessions)} sessions classified.`;

  return (
    <UsageSection
      className={className}
      description={caption}
      id="effort"
      title="Effort levels"
    >
      <UsageShareList
        label="Sessions by effort level"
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
    </UsageSection>
  );
}
