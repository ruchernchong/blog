import { formatTokens } from "./format";
import { type DayContribution, HIGH_USAGE_TOKENS } from "./types";

/**
 * Intensity bucket (0…4) → cell colour for the contribution heatmap. Level 0 is
 * a faint neutral (`bg-default`, which adapts in dark mode) for empty/zero days;
 * levels 1–4 are coral `--chart-*` steps (all derived from `--accent`), each
 * darker than the last in both themes. The tokens mirror in dark mode, so the
 * `dark:` classes run them in reverse to keep the busiest days darkest. Plain
 * module (no "use client") so both the server shell (legend) and the client
 * grid can import the array.
 *
 * Note: this theme has no `primary` token — coral is `--accent`, exposed as the
 * `--chart-*` steps — so we use those, not `bg-primary` (which falls to grey).
 */
export const INTENSITY_CLASSES = [
  "bg-default",
  "bg-[var(--chart-4)] dark:bg-[var(--chart-1)]",
  "bg-[var(--chart-3)] dark:bg-[var(--chart-2)]",
  "bg-[var(--chart-2)] dark:bg-[var(--chart-3)]",
  "bg-[var(--chart-1)] dark:bg-[var(--chart-4)]",
] as const;

/**
 * Outline for the busiest day only. Outlining every 1B+ day, or marking this one
 * with a dot, turns a busy month into a cluster of rings and holes.
 */
export const BUSIEST_DAY_CLASS = "ring-2 ring-foreground";

/** Fewest tokens a day needs for levels 1 to 4. */
const INTENSITY_FLOORS = [1, 100_000_000, 300_000_000, HIGH_USAGE_TOKENS];

/** Legend text for each level, in the same order as the classes. */
export const INTENSITY_LABELS = [
  "None",
  `<${formatTokens(INTENSITY_FLOORS[1])}`,
  ...INTENSITY_FLOORS.slice(1).map((floor) => `${formatTokens(floor)}+`),
];

/**
 * Heatmap level for a day's token total. The steps are fixed rather than
 * quantiles, so a colour always means the same volume and the top level is
 * exactly the days counted by `UsageSummary.highUsageDays`.
 */
export function intensityOf(tokens: number): DayContribution["intensity"] {
  return INTENSITY_FLOORS.filter((floor) => tokens >= floor)
    .length as DayContribution["intensity"];
}
