"use client";

import { Button, cn } from "@heroui/react";
import { INTENSITY_CLASSES } from "@workspace/usage";
import type { HeatmapLayout } from "@workspace/usage/heatmap-layout";
import { useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import { APP_LOCALE, APP_TIME_ZONE } from "@/constants/date-time";
import { usageParsers } from "../searchParams";
import { HeatmapGridClient } from "./heatmap-grid.client";

export interface HeatmapYear {
  /** Calendar year, e.g. "2026". */
  year: string;
  layout: HeatmapLayout;
}

interface UsageHeatmapClientProps {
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
        <div className="flex flex-wrap gap-2">
          {years.map((y) => (
            <Button
              key={y.year}
              onPress={() => onSelectYear?.(y.year)}
              size="sm"
              variant={y.year === active.year ? "primary" : "ghost"}
            >
              {y.year}
            </Button>
          ))}
        </div>
      )}

      <HeatmapGridClient
        layout={active.layout}
        modelDisplayNames={modelDisplayNames}
        today={today}
      />

      <div className="flex items-center gap-2 text-muted text-xs">
        <span>Less</span>
        {INTENSITY_CLASSES.map((className) => (
          <span
            className={cn("size-3 rounded-sm", className)}
            key={className}
          />
        ))}
        <span>More</span>
      </div>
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
