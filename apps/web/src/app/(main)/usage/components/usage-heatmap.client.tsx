"use client";

import { cn } from "@heroui/react";
import {
  INTENSITY_CLASSES,
  INTENSITY_LABELS,
  TOP_LEVEL_CLASS,
} from "@workspace/usage/heatmap-intensity";
import type { HeatmapLayout } from "@workspace/usage/heatmap-layout";
import type { BestDay } from "@workspace/usage/types";
import { useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import { APP_LOCALE, APP_TIME_ZONE } from "@/constants/date-time";
import { usageParsers } from "../searchParams";
import { HeatmapGridClient } from "./heatmap-grid.client";
import { UsageToggle } from "./usage-toggle.client";

export interface HeatmapYear {
  /** Calendar year, e.g. "2026". */
  year: string;
  layout: HeatmapLayout;
}

interface UsageHeatmapClientProps {
  /** All-time busiest day, marked in the year that contains it. */
  bestDay: BestDay | null;
  /** Registry slug → display name, for the per-day model rows. */
  modelDisplayNames: Record<string, string>;
  /** Newest year first; each layout is precomputed server-side. */
  years: HeatmapYear[];
}

const dateKeyFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  day: "2-digit",
  month: "2-digit",
  timeZone: APP_TIME_ZONE,
  year: "numeric",
});

function getTodayDateKey(date: Date) {
  const parts = dateKeyFormatter.formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

interface UsageHeatmapViewProps extends UsageHeatmapClientProps {
  /** An unknown year falls back to the newest. */
  selectedYear: string | null;
  onSelectYear?: (year: string) => void;
}

function UsageHeatmapView({
  bestDay,
  modelDisplayNames,
  years,
  selectedYear,
  onSelectYear,
}: Readonly<UsageHeatmapViewProps>) {
  const [today, setToday] = useState<string | null>(null);
  const active = years.find((y) => y.year === selectedYear) ?? years[0];

  useEffect(() => {
    setToday(getTodayDateKey(new Date()));
  }, []);

  return (
    <div className="flex flex-col gap-4">
      {years.length > 1 && (
        <UsageToggle
          label="Year"
          onChange={(year) => onSelectYear?.(year)}
          options={years.map(({ year }) => ({ value: year, label: year }))}
          value={active.year}
        />
      )}

      <HeatmapGridClient
        bestDay={bestDay}
        layout={active.layout}
        modelDisplayNames={modelDisplayNames}
        today={today}
        year={active.year}
      />

      <ul className="flex flex-wrap gap-4 text-muted text-xs">
        {INTENSITY_CLASSES.map((className, level) => (
          <li className="flex items-center gap-2" key={className}>
            <span
              aria-hidden="true"
              className={cn(
                "size-3 rounded-sm",
                className,
                level === 4 && TOP_LEVEL_CLASS,
              )}
            />
            {INTENSITY_LABELS[level]}
          </li>
        ))}
        {bestDay?.date.startsWith(active.year) && (
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                "grid size-3 place-items-center rounded-sm",
                INTENSITY_CLASSES[4],
                TOP_LEVEL_CLASS,
              )}
            >
              <span className="size-1 rounded-full bg-background" />
            </span>
            Busiest day
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * Filters the contribution heatmap to a single calendar year. Layouts arrive
 * ready-built and serializable, so switching years is a cheap re-render of an
 * already-computed grid. The year switcher only appears when there is more than
 * one year of data.
 */
export function UsageHeatmapClient(props: Readonly<UsageHeatmapClientProps>) {
  // `?year=` is the source of truth.
  const [selectedYear, setSelectedYear] = useQueryState(
    "year",
    usageParsers.year.withOptions({ history: "replace" }),
  );

  return (
    <UsageHeatmapView
      {...props}
      onSelectYear={setSelectedYear}
      selectedYear={selectedYear}
    />
  );
}

/**
 * Suspense fallback: the newest year, prerendered. The URL cannot be read
 * while prerendering, so without it the heatmap is missing from the HTML.
 */
export function UsageHeatmapFallback(props: Readonly<UsageHeatmapClientProps>) {
  return <UsageHeatmapView {...props} selectedYear={null} />;
}
