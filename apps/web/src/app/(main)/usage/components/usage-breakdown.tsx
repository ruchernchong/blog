"use client";

import {
  Button,
  Chip,
  cn,
  Dropdown,
  Label,
  SearchField,
  Typography,
  useIsHydrated,
} from "@heroui/react";
import { AreaChart } from "@heroui-pro/react/area-chart";
import {
  DataGrid,
  type DataGridColumn,
  type DataGridSelection,
  type DataGridSortDescriptor,
} from "@heroui-pro/react/data-grid";
import { NumberValue } from "@heroui-pro/react/number-value";
import {
  Cancel01Icon,
  FilterHorizontalIcon,
  LayoutTable02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Cost, UsageBreakdownRow } from "@workspace/usage/types";
import { useQueryState, useQueryStates } from "nuqs";
import {
  type CSSProperties,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  USAGE_SORT_COLUMNS,
  type UsageBreakdownView,
  type UsageSortColumn,
  usageParsers,
} from "../searchParams";
import { FreeModelChip } from "./free-model-chip";
import { ProviderLogo } from "./provider-logo";
import { UsageBreakdownList } from "./usage-breakdown-list";
import {
  type BreakdownNames,
  buildBreakdownTrend,
  columnPreferenceAfterChange,
  compareRows,
  filterRows,
  type ProviderOption,
  providerOptionsFor,
  rowDisplayName,
  rowLogoProviders,
  rowProviders,
} from "./usage-breakdown-rows";
import { UsageBreakdownTrend } from "./usage-breakdown-trend";
import { UsageModelProfileButton } from "./usage-model-profile-button";
import { UsageSection } from "./usage-section";
import { UsageSortControl } from "./usage-sort-control";
import { UsageToggle } from "./usage-toggle.client";

export interface BreakdownView {
  id: UsageBreakdownView;
  label: string;
  description: string;
  rows: UsageBreakdownRow[];
  /** Row keys in colour order for the chart; the rows' own order by default. */
  seriesOrder?: string[];
}

interface UsageBreakdownProps {
  className?: string;
  providerDisplayNames: Record<string, string>;
  modelDisplayNames: Record<string, string>;
  /** Model ids with open weights, per the registry. */
  openWeightModelIds: string[];
  title: string;
  /** Day the rows' sparklines end on (YYYY-MM-DD). */
  trendEnd: string;
  views: BreakdownView[];
}

const HIDEABLE_COLUMNS = [
  { id: "provider", label: "Provider" },
  { id: "trend", label: "Last 90 days" },
  { id: "tokens", label: "Tokens" },
  { id: "cost", label: "API Equivalent" },
  { id: "costPerMillionTokens", label: "$ / 1M Tokens" },
  { id: "messages", label: "Messages" },
];

/** Off until asked for, so the grid fits beside the page's other views. */
const HIDDEN_BY_DEFAULT = new Set(["provider", "messages"]);

/** Fixed metrics required by DataGrid `virtualized` (RAC TableLayout). */
const GRID_ROW_HEIGHT = 44;
const GRID_HEADING_HEIGHT = 40;
/**
 * `allowsColumnResize` wraps the grid in an `overflow: auto` resizable
 * container, so that is the element the sticky header and pinned column stick
 * to. Capping its height (14 rows) makes it the one scroller.
 */
const GRID_SCROLL_CLASS =
  "[&_[data-slot=table-resizable-container]]:max-h-[656px]";
/**
 * Virtualized cells sit in absolutely positioned wrappers, which traps the
 * cell's own `position: sticky`. Make the start-pinned wrapper sticky instead;
 * as the row's first child it stays in flow at `left: 0`. The header and body
 * wrappers' `overflow: hidden` would capture the sticky, so switch them to
 * `clip`, which clips the same without becoming a scroll container.
 */
const GRID_PINNED_START_CLASS =
  "[&_[role=presentation]:has(>[data-pinned=start])]:sticky! [&_[role=presentation]:has(>[data-pinned=start])]:z-10! [&_[role=presentation]:has(>[data-slot=table-header],>[data-slot=table-body])]:overflow-clip!";

/**
 * The tree cell's label grows to fit its content, so a long name with chips
 * would run into the next column. Hold it to the cell and let the name truncate.
 */
const GRID_NAME_CLASS =
  "[&_[data-slot=data-grid-tree-cell]>span:last-child]:min-w-0 [&_[data-slot=data-grid-tree-cell]>span:last-child]:grow";

/** Columns whose first sort is A to Z; figures start with the highest. */
const TEXT_COLUMNS = new Set<UsageSortColumn>(["key", "provider"]);

/** Breakdown state that lives in the URL. Defaults are kept out of the query string. */
const breakdownParsers = {
  view: usageParsers.view,
  q: usageParsers.q.withOptions({
    limitUrlUpdates: { method: "debounce", timeMs: 300 },
  }),
  provider: usageParsers.provider,
  free: usageParsers.free,
  open: usageParsers.open,
  sort: usageParsers.sort,
  dir: usageParsers.dir,
};

type BreakdownState = ReturnType<
  typeof useQueryStates<typeof breakdownParsers>
>[0];
type SetBreakdown = ReturnType<
  typeof useQueryStates<typeof breakdownParsers>
>[1];

interface UsageBreakdownContentProps extends UsageBreakdownProps {
  state: BreakdownState;
  setBreakdown: SetBreakdown;
  /** Opens a model's profile drawer. */
  onOpenProfile: (model: string) => void;
}

const DEFAULT_BREAKDOWN_STATE: BreakdownState = {
  view: breakdownParsers.view.defaultValue,
  q: breakdownParsers.q.defaultValue,
  provider: breakdownParsers.provider.defaultValue,
  free: breakdownParsers.free.defaultValue,
  open: breakdownParsers.open.defaultValue,
  sort: breakdownParsers.sort.defaultValue,
  dir: breakdownParsers.dir.defaultValue,
};

const ignoreBreakdownChange: SetBreakdown = async () => new URLSearchParams();
const ignoreProfile = () => {};

function isSortColumn(column: unknown): column is UsageSortColumn {
  return USAGE_SORT_COLUMNS.includes(column as UsageSortColumn);
}

const COMPACT_NUMBER_FORMAT_OPTIONS = {
  maximumFractionDigits: 2,
  notation: "compact",
} satisfies Intl.NumberFormatOptions;

const CURRENCY_FORMAT_OPTIONS = {
  currency: "USD",
  style: "currency",
} satisfies Intl.NumberFormatOptions;

function CostValue({ cost }: Readonly<{ cost: Cost }>) {
  if (cost === null) {
    return "N.A.";
  }

  return (
    <NumberValue
      formatOptions={CURRENCY_FORMAT_OPTIONS}
      locale="en-SG"
      value={cost}
    />
  );
}

function ProviderValue({
  providerDisplayNames,
  row,
}: Readonly<{
  providerDisplayNames: Record<string, string>;
  row: UsageBreakdownRow;
}>) {
  const providers = row.provider ? [row.provider] : row.providers;

  if (!providers?.length) {
    return "-";
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 items-center gap-1">
        {providers.map((provider) => (
          <ProviderLogo key={provider} provider={provider} />
        ))}
      </span>
      <span className="truncate">
        {/* Expandable rows name each provider in their children. */}
        {row.providerRows
          ? `${providers.length} providers`
          : providers
              .map((provider) => providerDisplayNames[provider] ?? provider)
              .join(", ")}
      </span>
    </span>
  );
}

function RowVisual({
  row,
  viewId,
}: Readonly<{
  row: UsageBreakdownRow;
  viewId: string;
}>) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      {rowLogoProviders(row, viewId).map((provider) => (
        <ProviderLogo key={provider} provider={provider} />
      ))}
    </span>
  );
}

function OpenWeightsChip({
  isOpenWeights,
}: Readonly<{ isOpenWeights: boolean }>) {
  if (!isOpenWeights) {
    return null;
  }

  return (
    <Chip className="shrink-0" size="sm" variant="soft">
      Open<span className="sr-only"> Weights</span>
    </Chip>
  );
}

function getColumns({
  names,
  onOpenProfile,
  openWeightModelIds,
  view,
}: {
  names: BreakdownNames;
  onOpenProfile: (model: string) => void;
  openWeightModelIds: ReadonlySet<string>;
  view: BreakdownView;
}): DataGridColumn<UsageBreakdownRow>[] {
  const { id: viewId, label: viewLabel } = view;
  const { providerDisplayNames } = names;
  // Provider splits share their model's key, so they are named by provider.
  const splits = new Set(view.rows.flatMap((row) => row.providerRows ?? []));
  const providersOf = (row: UsageBreakdownRow) =>
    rowProviders(row)
      .map((provider) => providerDisplayNames[provider] ?? provider)
      .join(", ");
  const columns: DataGridColumn<UsageBreakdownRow>[] = [
    {
      id: "key",
      header: viewLabel,
      accessorKey: "key",
      isRowHeader: true,
      allowsSorting: true,
      cell: (row) => (
        <span className="flex w-full min-w-0 items-center gap-2 overflow-hidden">
          <RowVisual row={row} viewId={viewId} />
          <span
            className="truncate font-medium"
            // The name too, since a long one is cut short.
            title={
              viewId === "model"
                ? `${rowDisplayName(row, viewId, names)} (${row.key})`
                : undefined
            }
          >
            {splits.has(row)
              ? providersOf(row)
              : rowDisplayName(row, viewId, names)}
          </span>
          {/* The logo is decorative, so say what it shows. */}
          {viewId === "model" && !splits.has(row) ? (
            <span className="sr-only">{providersOf(row)}</span>
          ) : null}
          <FreeModelChip cost={row.cost} viewId={viewId} />
          <OpenWeightsChip
            isOpenWeights={
              viewId === "model" && openWeightModelIds.has(row.key)
            }
          />
        </span>
      ),
      // Names are the longest text, so they get the spare width first.
      width: "3fr",
      minWidth: 260,
      pinned: "start",
    },
    ...(viewId === "provider"
      ? []
      : [
          {
            id: "provider",
            header: "Provider",
            accessorKey: "provider",
            allowsSorting: true,
            cell: (row) => (
              <ProviderValue
                providerDisplayNames={providerDisplayNames}
                row={row}
              />
            ),
            cellClassName: "text-muted",
            minWidth: 140,
          } satisfies DataGridColumn<UsageBreakdownRow>,
        ]),
    {
      id: "trend",
      header: "Last 90 days",
      align: "end",
      // A sparkline reads fine at this size; spare width goes to the text columns.
      width: 116,
      minWidth: 116,
      cell: (row) =>
        row.sparkline.some((value) => value > 0) ? (
          <AreaChart
            aria-hidden
            className="w-full"
            data={row.sparkline.map((value) => ({ value }))}
            height={24}
            margin={{ bottom: 0, left: 0, right: 0, top: 2 }}
          >
            <AreaChart.Area
              dataKey="value"
              dot={false}
              fill="var(--color-accent)"
              fillOpacity={0.1}
              isAnimationActive={false}
              stroke="var(--color-accent)"
              strokeWidth={1.5}
              type="monotone"
            />
          </AreaChart>
        ) : (
          <span className="text-muted">Not used</span>
        ),
    },
    {
      id: "tokens",
      header: "Tokens",
      align: "end",
      allowsSorting: true,
      cell: (row) => (
        <NumberValue
          formatOptions={COMPACT_NUMBER_FORMAT_OPTIONS}
          locale="en-SG"
          value={row.tokens}
        />
      ),
      cellClassName: "justify-end tabular-nums",
      minWidth: 90,
    },
    {
      id: "cost",
      header: "API Equivalent",
      align: "end",
      allowsSorting: true,
      cell: (row) => <CostValue cost={row.cost} />,
      cellClassName: "justify-end tabular-nums",
      minWidth: 125,
    },
    {
      id: "costPerMillionTokens",
      header: "$ / 1M Tokens",
      align: "end",
      allowsSorting: true,
      cell: (row) => <CostValue cost={row.costPerMillionTokens} />,
      cellClassName: "justify-end text-muted tabular-nums",
      minWidth: 115,
    },
    {
      id: "messages",
      header: "Messages",
      align: "end",
      allowsSorting: true,
      cell: (row) => <NumberValue locale="en-SG" value={row.messages} />,
      cellClassName: "justify-end tabular-nums",
      minWidth: 100,
    },
    ...(viewId === "model"
      ? [
          {
            id: "profile",
            header: "Profile",
            align: "end",
            // A split has no profile of its own; its model's row has it.
            cell: (row) =>
              splits.has(row) ? null : (
                <UsageModelProfileButton
                  label={rowDisplayName(row, viewId, names)}
                  onPress={() => onOpenProfile(row.key)}
                />
              ),
            cellClassName: "justify-end",
            minWidth: 90,
          } satisfies DataGridColumn<UsageBreakdownRow>,
        ]
      : []),
  ];

  return columns;
}

function FilterChip({
  clearLabel,
  label,
  onClear,
}: Readonly<{
  clearLabel: string;
  label: string;
  onClear: () => void;
}>) {
  return (
    <Chip className="gap-1 pe-1" size="sm" variant="soft">
      <Chip.Label>{label}</Chip.Label>
      <Button
        aria-label={clearLabel}
        className="size-4 min-w-0 p-0"
        isIconOnly
        onPress={onClear}
        size="sm"
        variant="ghost"
      >
        <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2} />
      </Button>
    </Chip>
  );
}

function ColumnsMenu({
  columnOptions,
  lockedColumn,
  onVisibleColumnsChange,
  visibleColumns,
}: Readonly<{
  columnOptions: { id: string; label: string }[];
  /** The sorted column: always shown, so its toggle is disabled. */
  lockedColumn: string;
  onVisibleColumnsChange: (keys: DataGridSelection) => void;
  visibleColumns: DataGridSelection;
}>) {
  return (
    <Dropdown>
      <Button size="sm" variant="outline">
        <HugeiconsIcon icon={LayoutTable02Icon} size={16} strokeWidth={1.5} />
        Columns
      </Button>
      <Dropdown.Popover>
        <Dropdown.Menu
          disabledKeys={[lockedColumn]}
          disallowEmptySelection
          onSelectionChange={onVisibleColumnsChange}
          selectedKeys={visibleColumns}
          selectionMode="multiple"
        >
          {columnOptions.map((column) => (
            <Dropdown.Item
              id={column.id}
              key={column.id}
              textValue={column.label}
            >
              <Label>{column.label}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function BreakdownToolbar({
  onFreeFilterChange,
  onOpenWeightsChange,
  onProviderFilterChange,
  onSearchChange,
  freeFilter,
  isOpenWeightsOnly,
  providerFilter,
  providerOptions,
  search,
  showOpenWeights,
}: Readonly<{
  onFreeFilterChange: (value: string) => void;
  onOpenWeightsChange: (value: boolean) => void;
  onProviderFilterChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  freeFilter: string;
  isOpenWeightsOnly: boolean;
  providerFilter: string;
  providerOptions: ProviderOption[];
  search: string;
  /** Open weights is a model property, so the toggle only shows in the model view. */
  showOpenWeights: boolean;
}>) {
  return (
    <div className="flex flex-wrap items-center gap-2 md:gap-4">
      <SearchField
        aria-label="Search breakdown rows"
        className="w-full sm:w-80"
        onChange={onSearchChange}
        value={search}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Search..." />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <Button
        size="sm"
        variant={freeFilter === "free" ? "primary" : "outline"}
        onPress={() =>
          onFreeFilterChange(freeFilter === "free" ? "all" : "free")
        }
        aria-pressed={freeFilter === "free"}
      >
        Free
      </Button>
      {showOpenWeights && (
        <Button
          size="sm"
          variant={isOpenWeightsOnly ? "primary" : "outline"}
          onPress={() => onOpenWeightsChange(!isOpenWeightsOnly)}
          aria-pressed={isOpenWeightsOnly}
        >
          Open Weights
        </Button>
      )}
      {providerOptions.length > 0 && (
        <Dropdown>
          <Button size="sm" variant="outline">
            <HugeiconsIcon
              icon={FilterHorizontalIcon}
              size={16}
              strokeWidth={1.5}
            />
            Provider
          </Button>
          <Dropdown.Popover>
            <Dropdown.Menu
              disallowEmptySelection
              onSelectionChange={(keys) =>
                onProviderFilterChange(
                  String(keys === "all" ? "all" : ([...keys][0] ?? "all")),
                )
              }
              selectedKeys={new Set([providerFilter])}
              selectionMode="single"
            >
              <Dropdown.Item id="all" textValue="All providers">
                <Label>All providers</Label>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
              {providerOptions.map((option) => (
                <Dropdown.Item
                  id={option.key}
                  key={option.key}
                  textValue={option.label}
                >
                  <Label>{option.label}</Label>
                  <Dropdown.ItemIndicator />
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      )}
    </div>
  );
}

/** Announced as filters change. Rendered once per layout, one of them hidden. */
function RowCount({
  className,
  count,
}: Readonly<{ className?: string; count: number }>) {
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap text-muted text-sm tabular-nums",
        className,
      )}
      role="status"
    >
      {count} {count === 1 ? "row" : "rows"}
    </span>
  );
}

function getTableScrollContainer(root: HTMLElement | null) {
  return (
    root?.querySelector<HTMLElement>(
      '[data-slot="table-resizable-container"]',
    ) ?? null
  );
}

function UsageBreakdownContent({
  className,
  providerDisplayNames,
  modelDisplayNames,
  openWeightModelIds,
  title,
  trendEnd,
  views,
  state: {
    view: selectedKey,
    q: search,
    provider: providerFilter,
    free: isFreeOnly,
    open: isOpenWeightsOnly,
    sort,
    dir,
  },
  setBreakdown,
  onOpenProfile,
}: Readonly<UsageBreakdownContentProps>) {
  const freeFilter = isFreeOnly ? "free" : "all";
  const sortDescriptor = useMemo<DataGridSortDescriptor>(
    () => ({
      column: sort,
      direction: dir === "asc" ? "ascending" : "descending",
    }),
    [sort, dir],
  );
  const [visibleColumns, setVisibleColumns] = useState<DataGridSelection>(
    new Set(
      HIDEABLE_COLUMNS.map((column) => column.id).filter(
        (id) => !HIDDEN_BY_DEFAULT.has(id),
      ),
    ),
  );
  const gridRef = useRef<HTMLDivElement>(null);
  const names = useMemo<BreakdownNames>(
    () => ({ providerDisplayNames, modelDisplayNames }),
    [providerDisplayNames, modelDisplayNames],
  );

  const openWeightModelIdSet = useMemo(
    () => new Set(openWeightModelIds),
    [openWeightModelIds],
  );

  const active = views.find((view) => view.id === selectedKey) ?? views[0];
  // A shared `?open=true` link on another view is ignored rather than emptying it.
  const isOpenWeightsFilterActive = isOpenWeightsOnly && active.id === "model";

  const setSearch = (q: string) => setBreakdown({ q });
  const setProviderFilter = (provider: string) => setBreakdown({ provider });
  const setFreeFilter = (value: string) =>
    setBreakdown({ free: value === "free" });
  const setOpenWeightsOnly = (open: boolean) => setBreakdown({ open });
  const setSortDescriptor = (descriptor: DataGridSortDescriptor) => {
    if (!isSortColumn(descriptor.column)) {
      return;
    }
    // The grid always starts a new column ascending, which for figures puts the
    // smallest and unpriced rows first.
    const isNewFigure =
      descriptor.column !== sort && !TEXT_COLUMNS.has(descriptor.column);
    setBreakdown({
      sort: descriptor.column,
      dir:
        descriptor.direction === "ascending" && !isNewFigure ? "asc" : "desc",
    });
  };

  const handleViewChange = (view: UsageBreakdownView) => {
    // `null` resets each key to its default and drops it from the URL.
    setBreakdown({
      view,
      q: null,
      provider: null,
      free: null,
      open: null,
      sort: null,
      dir: null,
    });
  };

  const handleClearFilters = () => {
    setBreakdown({ q: null, provider: null, free: null, open: null });
  };

  const providerOptions = useMemo<ProviderOption[]>(
    () => providerOptionsFor(active.rows, active.id, providerDisplayNames),
    [active, providerDisplayNames],
  );

  const sortedRows = useMemo(
    () =>
      // filterRows returns the prop array itself when nothing is filtered, so
      // sort a copy: sorting in place would reorder the caller's rows and
      // keep the same reference, which the scroll-reset effect relies on.
      [
        ...filterRows(
          active.rows,
          active.id,
          {
            search,
            providerFilter,
            freeOnly: isFreeOnly,
            openWeightModelIds: isOpenWeightsFilterActive
              ? openWeightModelIdSet
              : undefined,
          },
          names,
        ),
      ]
        .sort((a, b) => compareRows(a, b, sortDescriptor, active.id, names))
        .map((row) =>
          row.providerRows
            ? {
                ...row,
                // The parent keeps its combined totals; a provider filter
                // narrows only the splits beneath it.
                providerRows: row.providerRows
                  .filter(
                    (split) =>
                      providerFilter === "all" ||
                      split.provider === providerFilter,
                  )
                  .sort((a, b) =>
                    compareRows(a, b, sortDescriptor, active.id, names),
                  ),
              }
            : row,
        ),
    [
      active,
      isFreeOnly,
      isOpenWeightsFilterActive,
      names,
      openWeightModelIdSet,
      providerFilter,
      search,
      sortDescriptor,
    ],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset scroll when the visible row set changes; the array is the trigger, not a value we read
  useLayoutEffect(() => {
    getTableScrollContainer(gridRef.current)?.scrollTo(0, 0);
  }, [sortedRows]);

  // The sorted column is always shown, so a shared `?sort=` link never orders
  // rows by a column the visitor has hidden.
  const shownColumns = useMemo<DataGridSelection>(
    () =>
      visibleColumns === "all" ? "all" : new Set([...visibleColumns, sort]),
    [visibleColumns, sort],
  );

  // React Aria leaves `aria-sort` off on Android, which the server cannot know,
  // so sorting starts after hydration to keep the first render the same.
  const isHydrated = useIsHydrated();
  const columns = useMemo(
    () =>
      getColumns({
        names,
        onOpenProfile,
        openWeightModelIds: openWeightModelIdSet,
        view: active,
      })
        .filter(
          (column) =>
            column.id === "key" ||
            column.id === "profile" ||
            shownColumns === "all" ||
            shownColumns.has(column.id),
        )
        .map((column) => ({
          ...column,
          allowsSorting: isHydrated && column.allowsSorting,
        })),
    [
      active,
      isHydrated,
      names,
      onOpenProfile,
      openWeightModelIdSet,
      shownColumns,
    ],
  );

  const gridMinWidth = columns.reduce(
    (sum, { minWidth }) => sum + Number(minWidth ?? 0),
    0,
  );

  // The model list fills the column by itself; its other views are short.
  const trend = useMemo(
    () =>
      active.id === "model" || sortedRows.length === 0
        ? null
        : buildBreakdownTrend(sortedRows, active, names, trendEnd),
    [active, names, sortedRows, trendEnd],
  );

  const columnOptions =
    active.id === "provider"
      ? HIDEABLE_COLUMNS.filter((column) => column.id !== "provider")
      : HIDEABLE_COLUMNS;

  const hasActiveFilters =
    search !== "" ||
    providerFilter !== "all" ||
    freeFilter !== "all" ||
    isOpenWeightsFilterActive;

  return (
    <UsageSection
      className={className}
      description={active.description}
      id="explorer"
      title={title}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <UsageToggle
          label="Group by"
          onChange={handleViewChange}
          options={views.map(({ id, label }) => ({ value: id, label }))}
          value={active.id}
        />
        <div className="hidden lg:block">
          <ColumnsMenu
            columnOptions={columnOptions}
            lockedColumn={sort}
            onVisibleColumnsChange={(keys) =>
              setVisibleColumns((previous) =>
                columnPreferenceAfterChange(keys, previous, sort),
              )
            }
            visibleColumns={shownColumns}
          />
        </div>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <BreakdownToolbar
          onFreeFilterChange={setFreeFilter}
          onOpenWeightsChange={setOpenWeightsOnly}
          onProviderFilterChange={setProviderFilter}
          onSearchChange={setSearch}
          freeFilter={freeFilter}
          isOpenWeightsOnly={isOpenWeightsFilterActive}
          providerFilter={providerFilter}
          providerOptions={providerOptions}
          search={search}
          showOpenWeights={active.id === "model"}
        />
        <RowCount className="hidden lg:inline" count={sortedRows.length} />
      </div>
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2">
          {search !== "" && (
            <FilterChip
              clearLabel="Clear search"
              label={`Search: ${search}`}
              onClear={() => setSearch("")}
            />
          )}
          {freeFilter !== "all" && (
            <FilterChip
              clearLabel="Clear free filter"
              label="Free"
              onClear={() => setFreeFilter("all")}
            />
          )}
          {isOpenWeightsFilterActive && (
            <FilterChip
              clearLabel="Clear open weights filter"
              label="Open Weights"
              onClear={() => setOpenWeightsOnly(false)}
            />
          )}
          {providerFilter !== "all" && (
            <FilterChip
              clearLabel="Clear provider filter"
              label={`Provider: ${providerDisplayNames[providerFilter] ?? providerFilter}`}
              onClear={() => setProviderFilter("all")}
            />
          )}
          <Button onPress={handleClearFilters} size="sm" variant="ghost">
            Clear all
          </Button>
        </div>
      )}
      {/* Two-line rows until the grid's columns fit without scrolling. */}
      <div className="flex flex-col gap-4 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <UsageSortControl
            dir={dir}
            onChange={(nextSort, nextDir) =>
              setBreakdown({ sort: nextSort, dir: nextDir })
            }
            sort={sort}
          />
          <RowCount count={sortedRows.length} />
        </div>
        <UsageBreakdownList
          names={names}
          onOpenProfile={onOpenProfile}
          openWeightModelIds={openWeightModelIdSet}
          rows={sortedRows}
          viewId={active.id}
        />
      </div>
      <div
        className="hidden lg:block"
        ref={gridRef}
        // Exactly as wide as the shown columns need, so the grid scrolls to
        // reach the last one and no further.
        style={{ "--grid-min": `${gridMinWidth}px` } as CSSProperties}
      >
        <DataGrid
          allowsColumnResize
          virtualized
          aria-label="Usage breakdown"
          className={cn(
            GRID_SCROLL_CLASS,
            GRID_PINNED_START_CLASS,
            GRID_NAME_CLASS,
            "[&_.table__cell]:overflow-hidden [&_.table__cell]:whitespace-nowrap [&_.table__cell]:py-1 [&_.table__cell]:text-sm [&_.table__column]:py-2 [&_.table__column]:text-xs",
          )}
          columns={columns}
          contentClassName="min-w-(--grid-min)"
          data={sortedRows}
          getChildren={(row) => row.providerRows}
          // Provider splits share their model's key, so the provider tells them apart.
          getRowId={(row) => `${row.key}::${row.provider ?? "*"}`}
          headingHeight={GRID_HEADING_HEIGHT}
          onSortChange={setSortDescriptor}
          renderEmptyState={() => (
            <div className="py-8 text-center text-muted text-sm">
              No results match your filters.
            </div>
          )}
          rowHeight={GRID_ROW_HEIGHT}
          sortDescriptor={sortDescriptor}
          variant="primary"
        />
      </div>
      {/* Only where other views sit beside the Explorer and leave a gap. */}
      {trend && (
        <div className="hidden grow xl:flex">
          <UsageBreakdownTrend trend={trend} />
        </div>
      )}
      <Typography.Paragraph color="muted" size="xs">
        Token usage from Anthropic excludes Claude Design at this moment.
      </Typography.Paragraph>
    </UsageSection>
  );
}

/**
 * The Explorer: one dataset at a time, toggled with a segmented control. Rows
 * can be searched, filtered by provider, and sorted; column visibility is
 * user-toggleable. Phones and tablets get two-line rows
 * instead of the grid.
 */
export function UsageBreakdown(props: Readonly<UsageBreakdownProps>) {
  // The URL is the source of truth for view, filters, and sort, so a filtered
  // breakdown is shareable. Column visibility is a display preference and stays local.
  const [state, setBreakdown] = useQueryStates(breakdownParsers, {
    history: "replace",
  });
  // Read by the page-level drawer, so a profile is also linkable.
  const [, setModel] = useQueryState(
    "model",
    usageParsers.model.withOptions({ history: "replace" }),
  );

  return (
    <UsageBreakdownContent
      {...props}
      onOpenProfile={setModel}
      setBreakdown={setBreakdown}
      state={state}
    />
  );
}

/**
 * Suspense fallback: the unfiltered default view, prerendered. The URL cannot
 * be read while prerendering, so without it the Explorer is missing from the HTML.
 */
export function UsageBreakdownFallback(props: Readonly<UsageBreakdownProps>) {
  return (
    <UsageBreakdownContent
      {...props}
      onOpenProfile={ignoreProfile}
      setBreakdown={ignoreBreakdownChange}
      state={DEFAULT_BREAKDOWN_STATE}
    />
  );
}
