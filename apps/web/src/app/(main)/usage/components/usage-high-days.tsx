import { formatTokens } from "@workspace/usage/format";
import { type BestDay, HIGH_USAGE_TOKENS } from "@workspace/usage/types";
import { format, parseISO } from "date-fns";

interface UsageHighDaysProps {
  /** Biggest first, across every year. */
  days: BestDay[];
}

/** Names the days behind the header's "1B+ token days" figure. */
export function UsageHighDays({ days }: Readonly<UsageHighDaysProps>) {
  if (days.length === 0) {
    return null;
  }

  const title = `Days at ${formatTokens(HIGH_USAGE_TOKENS)}+ tokens`;
  return (
    <div className="flex flex-col gap-4">
      <h3 className="font-semibold text-base">{title}</h3>
      <ol
        aria-label={title}
        className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm md:grid-cols-3 lg:grid-cols-4 lg:gap-x-12"
      >
        {days.map(({ date, tokens }) => (
          <li className="flex justify-between gap-2" key={date}>
            <time className="text-muted" dateTime={date}>
              {format(parseISO(date), "d MMM yyyy")}
            </time>
            <span className="font-medium tabular-nums">
              {formatTokens(tokens)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
