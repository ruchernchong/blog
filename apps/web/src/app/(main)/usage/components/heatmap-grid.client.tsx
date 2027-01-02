"use client";

import { cn, Label, Meter, Popover, ScrollShadow } from "@heroui/react";
import {
  BubbleChatIcon,
  DatabaseIcon,
  DollarCircleIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  formatCost,
  formatNumber,
  formatTokens,
} from "@workspace/usage/format";
import {
  BUSIEST_DAY_CLASS,
  INTENSITY_CLASSES,
} from "@workspace/usage/heatmap-intensity";
import type {
  HeatmapCell,
  HeatmapLayout,
} from "@workspace/usage/heatmap-layout";
import type {
  BestDay,
  DayContribution,
  ModelDayBreakdown,
} from "@workspace/usage/types";
import { format, parseISO } from "date-fns";
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { UsageSkyline } from "./usage-skyline";

/** Days each arrow key moves by: columns are weeks, rows are weekdays. */
const ARROW_STEPS: Record<string, number> = {
  ArrowDown: 1,
  ArrowLeft: -7,
  ArrowRight: 7,
  ArrowUp: -1,
};

/** Width in pixels of the fade on an edge that hides more weeks. */
const EDGE_FADE = 24;

/** Only days with usage open a breakdown, so only they take focus. */
const isPressable = (cell: HeatmapCell | undefined) =>
  (cell?.contribution?.totals.tokens ?? 0) > 0;

interface HeatmapGridClientProps {
  /** All-time busiest day, marked in the year that contains it. */
  bestDay: BestDay | null;
  layout: HeatmapLayout;
  /** Registry slug → display name, for the per-day model rows. */
  modelDisplayNames: Record<string, string>;
  today: string | null;
  /** Calendar year shown, for the grid's accessible name. */
  year: string;
}

/**
 * Hand-rolled contribution grid: one CSS-grid column per week (Sun→Sat rows).
 * Only active days are pressable: each opens a HeroUI Popover with the day's
 * totals as icon-led figures and the models that ran. The content renders
 * lazily on open, so the ~250-cell grid stays light.
 *
 * The grid is one tab stop: arrow keys move between active days, so keyboard
 * users are not walked through a whole year to reach the next section.
 *
 * A caption under the grid tracks the hovered/focused day and spells out the
 * press affordance — a heatmap otherwise reads as decoration, and the popover
 * is the only way to reach a day's breakdown.
 *
 * The grid keeps its cell size and scrolls horizontally when the container is
 * too narrow for a full year, rather than shrinking cells to fit. A press
 * target is the whole point here, so width is the thing that gives.
 */
export function HeatmapGridClient({
  bestDay,
  layout,
  modelDisplayNames,
  today,
  year,
}: Readonly<HeatmapGridClientProps>) {
  const { weeks, monthLabels } = layout;
  const [preview, setPreview] = useState<DayContribution | null>(null);
  // Kept apart from `preview`: a skyline bar cannot be selected, so its caption
  // must not say so.
  const [hoveredBar, setHoveredBar] = useState<DayContribution | null>(null);
  const captionDay = preview ?? hoveredBar;
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // The day worth opening on: today while viewing the year that contains it,
  // otherwise the last active day, so the view never opens on empty weeks.
  // Deriving it as a plain date also gives the effect below a dependency that
  // changes on a year switch.
  const anchorDate = useMemo(() => {
    const days = weeks.flat();
    const anchor =
      days.find((cell) => cell.date !== null && cell.date === today) ??
      days.findLast(isPressable);
    return anchor?.date ?? null;
  }, [weeks, today]);

  // When the year does not fit, opening on January is the least useful view: in
  // August that is eight months of empty cells. Assigning scrollLeft keeps this
  // inside the scroller, where `scrollIntoView` would drag the whole page down
  // to the heatmap on load.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !anchorDate) {
      return;
    }

    const furthest = scroller.scrollWidth - scroller.clientWidth;
    if (furthest <= 0) {
      return;
    }

    const anchor = scroller.querySelector(`[data-date="${anchorDate}"]`);
    if (!anchor) {
      scroller.scrollLeft = furthest;
      return;
    }

    // Right-align the anchor, clear of the fade, so the run-up to it is what
    // fills the view.
    const cell = anchor.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const offset = cell.right - view.left + scroller.scrollLeft;
    scroller.scrollLeft = Math.min(
      furthest,
      offset - scroller.clientWidth + EDGE_FADE,
    );
  }, [anchorDate]);

  // The one day Tab lands on: the last one focused, else the latest active day.
  const cells = weeks.flat();
  const tabStopDate = (
    cells.find((cell) => cell.date === focusedDate && isPressable(cell)) ??
    cells.findLast(isPressable)
  )?.date;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Leave browser shortcuts such as Alt+Left (Back) alone.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const step = ARROW_STEPS[event.key];
    const date = (event.target as HTMLElement).dataset.date;
    if (!step || !date) {
      return;
    }
    event.preventDefault();
    // Skip idle days rather than stopping at the first gap.
    let index = cells.findIndex((cell) => cell.date === date) + step;
    while (cells[index] && !isPressable(cells[index])) {
      index += step;
    }
    const next = cells[index]?.date;
    if (next) {
      scrollerRef.current
        ?.querySelector<HTMLElement>(`[data-date="${next}"]`)
        ?.focus();
    }
  };

  // One stretchable column per week so the grid fills its container's full
  // width; cells stay square via `aspect-square`. The floor matters more than
  // the ceiling: with 53 columns, `minmax(0, …)` lets the gaps eat most of a
  // phone's width and collapses cells until they are far too small to press. Below the floor the grid scrolls instead of shrinking.
  // The floor itself comes from `--heatmap-cell` so it can differ by breakpoint.
  const columns = `repeat(${weeks.length}, minmax(var(--heatmap-cell), 1fr))`;
  // The same floor for the whole stack. The grids would overflow to it on their
  // own, but the skyline has no columns to hold it open.
  const minWidth = `calc(${weeks.length} * (var(--heatmap-cell) + var(--heatmap-gap)) - var(--heatmap-gap))`;

  return (
    <div className="flex w-full flex-col gap-2">
      {/* Every row shares `columns`, so they stay column-aligned inside the one
          scroller. The caption sits outside it and stays put while you scroll.
          The padding is clearance, not spacing: `overflow-x` resolves the
          vertical axis to `auto` as well, which would otherwise crop the hover
          scale and focus ring on the edge cells.

          A thumb needs more than a cursor does, so phones get the larger floor
          and scroll. From `sm` up the floor is the largest that still fits a
          whole year in the `sm` container (608px), and the gap narrows so
          the small cells read as one surface rather than separate dots.

          The fade shows that more weeks are off that edge. Its solid strip for
          a scrollbar is cut to the padding, so the bottom row fades too. */}
      <ScrollShadow
        className="p-1.5 [--heatmap-cell:20px] [--heatmap-gap:4px] [--scroll-shadow-scrollbar-size:0.375rem] sm:[--heatmap-cell:9px] sm:[--heatmap-gap:2px]"
        orientation="horizontal"
        ref={scrollerRef}
        size={EDGE_FADE}
      >
        <div className="flex flex-col gap-2" style={{ minWidth }}>
          <UsageSkyline
            bestDay={bestDay}
            markedDate={captionDay?.date ?? null}
            onHover={setHoveredBar}
            weeks={weeks}
          />

          {/* Month labels: one slot per week column, label at its start column. */}
          <div
            className="grid gap-(--heatmap-gap) text-muted text-xs"
            style={{ gridTemplateColumns: columns }}
          >
            {weeks.map((week, weekIndex) => {
              const month = monthLabels.find((m) => m.weekIndex === weekIndex);
              return (
                <div
                  className="h-4"
                  key={week.map((cell) => cell.date ?? "").join("|")}
                >
                  {month?.label}
                </div>
              );
            })}
          </div>

          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls */}
          <div
            aria-label={`Active days in ${year}. Use the arrow keys to move between days.`}
            className="grid grid-flow-col grid-rows-7 gap-(--heatmap-gap)"
            onKeyDown={handleKeyDown}
            role="group"
            style={{ gridTemplateColumns: columns }}
          >
            {weeks.map((week, weekIndex) =>
              week.map((cell, dayIndex) => (
                <Cell
                  cell={cell}
                  isBusiest={cell.date !== null && cell.date === bestDay?.date}
                  isTabStop={cell.date !== null && cell.date === tabStopDate}
                  modelDisplayNames={modelDisplayNames}
                  onFocusDate={setFocusedDate}
                  onPreview={setPreview}
                  today={today}
                  // biome-ignore lint/suspicious/noArrayIndexKey: grid position is the identity
                  key={`${weekIndex}-${dayIndex}`}
                />
              )),
            )}
          </div>
        </div>
      </ScrollShadow>

      {/* Reserved height, so swapping days never shifts the layout. Narrow
          screens need two lines for the same caption, hence the breakpoint. */}
      <p className="min-h-10 text-sm sm:min-h-5">
        {captionDay ? (
          <>
            <span className="font-medium">
              {format(parseISO(captionDay.date), "d MMM yyyy")}
            </span>
            <span className="text-muted">
              {" · "}
              {formatTokens(captionDay.totals.tokens)} tokens ·{" "}
              {formatCost(captionDay.totals.cost)}
              {preview && " · select for details"}
            </span>
          </>
        ) : (
          <span className="text-muted">
            Select an active day for its breakdown.
          </span>
        )}
      </p>
    </div>
  );
}

function Cell({
  cell,
  isBusiest,
  isTabStop,
  modelDisplayNames,
  onFocusDate,
  onPreview,
  today,
}: Readonly<{
  cell: HeatmapCell;
  isBusiest: boolean;
  isTabStop: boolean;
  modelDisplayNames: Record<string, string>;
  onFocusDate: (date: string) => void;
  onPreview: (day: DayContribution | null) => void;
  today: string | null;
}>) {
  const day = cell.contribution;

  // Padding slot outside the calendar year: render a plain square so only real
  // days expose activity stats.
  if (!day) {
    return <div className="aspect-square w-full rounded-xs bg-transparent" />;
  }

  const isToday = day.date === today;
  // Dashed, so it is not mistaken for the solid outline of the busiest day.
  const todayOutline =
    isToday && "outline-2 outline-dashed outline-muted outline-offset-1";

  // Idle and future days have no breakdown to open. Keep the base swatch so the
  // year grid stays complete, and fade the future so it does not read as idle.
  if (!isPressable(cell)) {
    return (
      <div
        className={cn(
          "aspect-square w-full rounded-xs",
          INTENSITY_CLASSES[0],
          today && day.date > today && "opacity-40",
          todayOutline,
        )}
        data-date={day.date}
      />
    );
  }

  const label = format(parseISO(day.date), "d MMM yyyy");
  const heading = isToday ? `Today, ${label}` : label;

  return (
    <Popover>
      <Popover.Trigger
        aria-label={`${isToday ? "Today, " : ""}${label}${isBusiest ? ", busiest day" : ""}: ${formatTokens(day.totals.tokens)} tokens, ${formatCost(day.totals.cost)}, ${formatNumber(day.totals.messages)} messages`}
        // Scroll anchor for the grid; see the effect in HeatmapGridClient.
        data-date={day.date}
        onBlur={() => onPreview(null)}
        onFocus={() => {
          onFocusDate(day.date);
          onPreview(day);
        }}
        onPointerEnter={() => onPreview(day)}
        onPointerLeave={() => onPreview(null)}
        className={cn(
          "block aspect-square w-full cursor-pointer rounded-xs transition duration-150 ease-out hover:scale-125 hover:ring-2 hover:ring-accent/60 hover:ring-offset-1 hover:ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          INTENSITY_CLASSES[day.intensity],
          isBusiest && BUSIEST_DAY_CLASS,
          todayOutline,
        )}
        tabIndex={isTabStop ? 0 : -1}
      ></Popover.Trigger>
      {/* Sized to its content (capped), not a fixed width: the figures row is
          the widest thing here and a five-figure cost would otherwise spill. */}
      <Popover.Content className="w-max max-w-72" offset={8}>
        <Popover.Dialog className="flex flex-col gap-3">
          <Popover.Heading className="text-sm">{heading}</Popover.Heading>

          <dl className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Stat
              icon={DollarCircleIcon}
              label="API equivalent"
              value={formatCost(day.totals.cost)}
            />
            <Stat
              icon={DatabaseIcon}
              label="Tokens"
              value={formatTokens(day.totals.tokens)}
            />
            <Stat
              icon={BubbleChatIcon}
              label="Messages"
              value={formatNumber(day.totals.messages)}
            />
          </dl>

          <ModelRows
            displayNames={modelDisplayNames}
            models={day.models}
            total={day.totals.tokens}
          />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** Icon-led figure: the icon carries the meaning, the label is for readers. */
function Stat({
  icon,
  label,
  value,
}: Readonly<{
  icon: IconSvgElement;
  label: string;
  value: string;
}>) {
  return (
    <div className="flex items-center gap-1.5">
      <HugeiconsIcon
        className="size-4 shrink-0 text-muted"
        icon={icon}
        strokeWidth={1.5}
      />
      <dt className="sr-only">{label}</dt>
      <dd className="whitespace-nowrap text-sm">{value}</dd>
    </div>
  );
}

/**
 * What ran that day: the biggest models by tokens, with their token counts.
 * Names come from the model registry when it has one, so a row reads
 * "Claude Opus 4.5" rather than a routing slug.
 */
function ModelRows({
  displayNames,
  models,
  total,
}: Readonly<{
  displayNames: Record<string, string>;
  models: ModelDayBreakdown[];
  total: number;
}>) {
  if (models.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {models.map((model) => (
        // Measured against the whole day, so bars stopping short of full width
        // is itself the signal that models beyond the top few were trimmed.
        <Meter
          key={model.model}
          size="sm"
          value={total > 0 ? (model.tokens / total) * 100 : 0}
          valueLabel={formatTokens(model.tokens)}
        >
          <Label className="truncate text-muted text-xs">
            {displayNames[model.model] ?? model.model}
          </Label>
          <Meter.Output className="whitespace-nowrap text-xs" />
          <Meter.Track>
            <Meter.Fill />
          </Meter.Track>
        </Meter>
      ))}
    </div>
  );
}
