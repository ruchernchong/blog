import { agentLabel } from "@workspace/usage/narrative";
import { providerForAgent } from "@workspace/usage/providers";
import type { Cost, UsageBreakdownRow } from "@workspace/usage/types";
import { OTHER_SERIES_KEY } from "@workspace/usage/weekly-insights";
import { addDays, format, parseISO } from "date-fns";
import { OTHER_SERIES_COLOR, SERIES_COLORS } from "./usage-series";

/**
 * Pure row logic for the usage Explorer, shared by the desktop DataGrid and
 * the two-line rows below `lg`. Kept free of UI imports so it is unit-testable.
 */

/** Structurally compatible with the DataGrid's sort descriptor. */
export interface BreakdownSort {
  column: string | number;
  direction: "ascending" | "descending";
}

export interface BreakdownNames {
  providerDisplayNames: Record<string, string>;
  modelDisplayNames: Record<string, string>;
}

export interface BreakdownFilters {
  search: string;
  /** Provider slug, or "all". */
  providerFilter: string;
  /** Only free (zero or unpriced) rows. */
  freeOnly: boolean;
  /** When set, keep only these model ids (the Open Weights filter). */
  openWeightModelIds?: ReadonlySet<string>;
}

export interface ProviderOption {
  key: string;
  label: string;
}

export function rowProviders(row: UsageBreakdownRow): string[] {
  return row.providers ?? (row.provider ? [row.provider] : []);
}

/** Providers whose logos stand for a row. An agent shows its maker's. */
export function rowLogoProviders(
  row: UsageBreakdownRow,
  viewId: string,
): string[] {
  if (viewId === "agent") {
    return [providerForAgent(row.key)];
  }
  return viewId === "provider" ? [row.key] : rowProviders(row);
}

export function rowDisplayName(
  row: UsageBreakdownRow,
  viewId: string,
  { providerDisplayNames, modelDisplayNames }: BreakdownNames,
): string {
  if (viewId === "provider") {
    return providerDisplayNames[row.key] ?? row.key;
  }
  if (viewId === "model") {
    return modelDisplayNames[row.key] ?? row.key;
  }
  if (viewId === "agent") {
    return agentLabel(row.key);
  }
  return row.key;
}

/** Sort N.A. costs below every priced value (when sorted descending). */
const sortableCost = (cost: Cost): number => cost ?? Number.NEGATIVE_INFINITY;

export function compareRows(
  a: UsageBreakdownRow,
  b: UsageBreakdownRow,
  sort: BreakdownSort,
  viewId: string,
  names: BreakdownNames,
): number {
  const result = (() => {
    switch (sort.column) {
      case "key":
        return rowDisplayName(a, viewId, names).localeCompare(
          rowDisplayName(b, viewId, names),
        );
      case "provider":
        return (a.provider ?? a.providers?.join(", ") ?? "").localeCompare(
          b.provider ?? b.providers?.join(", ") ?? "",
        );
      case "tokens":
        return a.tokens - b.tokens;
      case "messages":
        return a.messages - b.messages;
      case "cost":
        return sortableCost(a.cost) - sortableCost(b.cost);
      case "costPerMillionTokens":
        return (
          sortableCost(a.costPerMillionTokens) -
          sortableCost(b.costPerMillionTokens)
        );
      default:
        return 0;
    }
  })();

  return sort.direction === "descending" ? -result : result;
}

/** Search (name or provider), provider, free and open-weight filters, in that order. */
export function filterRows(
  rows: UsageBreakdownRow[],
  viewId: string,
  { search, providerFilter, freeOnly, openWeightModelIds }: BreakdownFilters,
  names: BreakdownNames,
): UsageBreakdownRow[] {
  let filtered = rows;

  if (search) {
    const query = search.toLowerCase();
    filtered = filtered.filter(
      (row) =>
        rowDisplayName(row, viewId, names).toLowerCase().includes(query) ||
        rowProviders(row).some((provider) =>
          (names.providerDisplayNames[provider] ?? provider)
            .toLowerCase()
            .includes(query),
        ),
    );
  }

  if (providerFilter !== "all") {
    filtered = filtered.filter((row) =>
      rowProviders(row).includes(providerFilter),
    );
  }

  if (freeOnly) {
    filtered = filtered.filter((row) => row.cost === 0 || row.cost === null);
  }

  if (openWeightModelIds) {
    filtered = filtered.filter((row) => openWeightModelIds.has(row.key));
  }

  return filtered;
}

/** Providers present in a non-provider view, sorted by display name. */
export function providerOptionsFor(
  rows: UsageBreakdownRow[],
  viewId: string,
  providerDisplayNames: Record<string, string>,
): ProviderOption[] {
  if (viewId === "provider") {
    return [];
  }

  const keys = new Set<string>();
  for (const row of rows) {
    for (const provider of rowProviders(row)) {
      keys.add(provider);
    }
  }

  return [...keys]
    .map((key) => ({ key, label: providerDisplayNames[key] ?? key }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface BreakdownTrend {
  /** One entry a day, oldest first, with tokens under each series' key. */
  days: ({ date: string } & Record<string, number | string>)[];
  /** Series used in the window, in colour order. */
  series: { key: string; label: string; color: string; tokens: number }[];
}

/**
 * The shown rows' sparklines as one stacked chart. Colours go by a row's place
 * in `seriesOrder` (the whole view by default), so filtering or sorting never
 * repaints one. Rows past the last colour share one grey series, called "Other"
 * once it holds several. Days without usage carry no value.
 */
export function buildBreakdownTrend(
  shownRows: UsageBreakdownRow[],
  view: { id: string; rows: UsageBreakdownRow[]; seriesOrder?: string[] },
  names: BreakdownNames,
  /** Day the sparklines end on (YYYY-MM-DD). */
  lastDate: string,
): BreakdownTrend {
  const order = view.seriesOrder ?? view.rows.map((row) => row.key);
  const slotOf = (row: UsageBreakdownRow) => {
    const index = order.indexOf(row.key);
    return index === -1 ? order.length : index;
  };
  const end = parseISO(lastDate);
  const length = view.rows[0]?.sparkline.length ?? 0;
  const days: BreakdownTrend["days"] = Array.from({ length }, (_, index) => ({
    date: format(addDays(end, index - length + 1), "yyyy-MM-dd"),
  }));
  const series = new Map<string, BreakdownTrend["series"][number]>();

  for (const row of [...shownRows].sort((a, b) => slotOf(a) - slotOf(b))) {
    const tokens = row.sparkline.reduce((sum, value) => sum + value, 0);
    if (tokens === 0) {
      continue;
    }
    const color = SERIES_COLORS[slotOf(row)];
    const key = color ? row.key : OTHER_SERIES_KEY;
    const entry = series.get(key);
    series.set(key, {
      key,
      label: entry ? "Other" : rowDisplayName(row, view.id, names),
      color: color ?? OTHER_SERIES_COLOR,
      tokens: (entry?.tokens ?? 0) + tokens,
    });

    for (const [day, value] of row.sparkline.entries()) {
      if (value > 0) {
        days[day][key] = Number(days[day][key] ?? 0) + value;
      }
    }
  }

  return { days, series: [...series.values()] };
}

/** A column visibility selection, as the DataGrid and menu report it. */
export type ColumnSelection = "all" | Set<string | number>;

/**
 * The visibility preference to store after a Columns-menu change. The sorted
 * column is shown (and locked) in the menu whatever the preference is, so it
 * arrives in every selection; keep it only if the visitor had chosen to show
 * it, so sorting by a hidden column never turns it on for good.
 */
export function columnPreferenceAfterChange(
  next: ColumnSelection,
  previous: ColumnSelection,
  lockedColumn: string,
): ColumnSelection {
  if (next === "all" || previous === "all" || previous.has(lockedColumn)) {
    return next;
  }
  const preference = new Set(next);
  preference.delete(lockedColumn);
  return preference;
}
