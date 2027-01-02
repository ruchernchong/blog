import { formatTokens } from "@workspace/usage/format";
import type { HeatmapCell } from "@workspace/usage/heatmap-layout";
import {
  type BestDay,
  type DayContribution,
  HIGH_USAGE_TOKENS,
} from "@workspace/usage/types";
import { format, parseISO } from "date-fns";

interface UsageSkylineProps {
  /** The heatmap's week columns, so each bar sits above its own week. */
  weeks: HeatmapCell[][];
  /** All-time busiest day: sets the scale, and is labelled in its own year. */
  bestDay: BestDay | null;
  /** Day named in the caption, marked here with a faint band. */
  markedDate: string | null;
  onHover: (day: DayContribution | null) => void;
}

const DAYS_PER_WEEK = 7;
/** Share of a day's slot its bar fills; the rest is the gap to the next bar. */
const BAR_WIDTH = 0.7;
/** Keeps a small day visible next to a peak dozens of times its size. */
const MIN_BAR_HEIGHT = 1;

/** Bars as one SVG path, which is far lighter than an element per day. */
function toBarPath(cells: HeatmapCell[], scaleMax: number): string {
  return cells
    .map((cell, index) => {
      const tokens = cell.contribution?.totals.tokens ?? 0;
      if (tokens <= 0) return "";
      const height = Math.max((tokens / scaleMax) * 100, MIN_BAR_HEIGHT);
      return `M${index} 100V${(100 - height).toFixed(2)}h${BAR_WIDTH}V100z`;
    })
    .join("");
}

/**
 * Daily tokens on a plain linear scale, above the heatmap and on the same
 * weeks. The heatmap's steps cap at 1B, so they cannot show how far a day went
 * past it; this can. Every year shares one scale, and only days that reach the
 * 1B line take the heatmap's top colour.
 *
 * Hidden from assistive tech: the heatmap below names every day it draws.
 */
export function UsageSkyline({
  weeks,
  bestDay,
  markedDate,
  onHover,
}: Readonly<UsageSkylineProps>) {
  const cells = weeks.flat();
  const slots = weeks.length * DAYS_PER_WEEK;
  // Always some headroom over 1B, so the line and the label above it stay
  // inside the plot before the line is first hit.
  const scaleMax = Math.max(bestDay?.tokens ?? 0, HIGH_USAGE_TOKENS * 1.15);
  const isHigh = (cell: HeatmapCell) =>
    (cell.contribution?.totals.tokens ?? 0) >= HIGH_USAGE_TOKENS;
  const blank: HeatmapCell = { date: null, contribution: null };

  const bestIndex = bestDay
    ? cells.findIndex((cell) => cell.date === bestDay.date)
    : -1;
  const markedIndex = markedDate
    ? cells.findIndex((cell) => cell.date === markedDate)
    : -1;
  const bestPosition = ((bestIndex + BAR_WIDTH / 2) / slots) * 100;
  // Put the label on the roomier side of its bar.
  const isLabelBefore = bestPosition > 50;

  return (
    // The pull matches the heatmap's trailing column gap, which its last
    // week does not have, so the slots line up with the columns.
    <div aria-hidden="true" className="relative -mr-(--heatmap-gap) h-40">
      <svg
        className="size-full"
        onPointerLeave={() => onHover(null)}
        onPointerMove={(event) => {
          const { left, width } = event.currentTarget.getBoundingClientRect();
          const index = Math.floor(((event.clientX - left) / width) * slots);
          const day = cells[index]?.contribution;
          onHover(day && day.totals.tokens > 0 ? day : null);
        }}
        preserveAspectRatio="none"
        role="presentation"
        viewBox={`0 0 ${slots} 100`}
      >
        {markedIndex >= 0 && (
          <rect
            className="fill-default"
            height={100}
            width={1}
            x={markedIndex}
          />
        )}
        <path
          className="fill-muted/60"
          d={toBarPath(
            cells.map((cell) => (isHigh(cell) ? blank : cell)),
            scaleMax,
          )}
        />
        <path
          className="fill-[var(--chart-1)] dark:fill-[var(--chart-4)]"
          d={toBarPath(
            cells.map((cell) => (isHigh(cell) ? cell : blank)),
            scaleMax,
          )}
        />
      </svg>

      <div
        className="pointer-events-none absolute inset-x-0 border-muted border-t border-dashed"
        style={{ top: `${100 - (HIGH_USAGE_TOKENS / scaleMax) * 100}%` }}
      >
        {/* Above the line: below it is where most bars are. Below `sm`, where
            the year scrolls, it sticks clear of the heatmap's edge fade. */}
        <span className="sticky left-6 block w-fit -translate-y-full text-muted text-xs tabular-nums sm:left-0">
          {formatTokens(HIGH_USAGE_TOKENS)}
        </span>
      </div>

      {bestDay && bestIndex >= 0 && (
        <span
          className="pointer-events-none absolute top-0 whitespace-nowrap bg-background px-2 font-medium text-sm tabular-nums"
          style={
            isLabelBefore
              ? { right: `${100 - bestPosition + 0.2}%` }
              : { left: `${bestPosition + 0.2}%` }
          }
        >
          {formatTokens(bestDay.tokens)}{" "}
          <span className="font-normal text-muted">
            {format(parseISO(bestDay.date), "d MMM")}
          </span>
        </span>
      )}
    </div>
  );
}
