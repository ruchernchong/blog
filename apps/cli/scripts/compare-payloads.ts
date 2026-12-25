import type { EffortRow, UsageRow } from "@workspace/usage/ingest";

export interface Snapshot {
  device: string;
  rows: UsageRow[];
  effortRows: EffortRow[];
}

export interface Comparison {
  /** Rows the installed collector reported twice alike, which the build matched. */
  exact: number;
  /** Rows that grew between its two runs, with the build's value in between. */
  growing: number;
  mismatches: string[];
}

const COUNTS = [
  "inputTokens",
  "outputTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "reasoningTokens",
  "totalTokens",
  "messages",
] as const satisfies (keyof UsageRow)[];

/**
 * Judges a build's run that happened between two runs of the installed collector.
 * Agents keep writing logs meanwhile, so a row that both of those agree on must
 * match exactly, and one that moved must land between them.
 */
export function comparePayloads(
  before: Snapshot,
  build: Snapshot,
  after: Snapshot,
): Comparison {
  const result: Comparison = { exact: 0, growing: 0, mismatches: [] };
  if (build.device !== before.device) {
    result.mismatches.push(
      describe("device", before.device, build.device, after.device),
    );
  }
  judge(result, before.rows, build.rows, after.rows, rowKey, isBetween);
  judge(
    result,
    before.effortRows,
    build.effortRows,
    after.effortRows,
    (row) => `effort|${row.date}|${row.agent}`,
    // Effort counts can move both ways, so a moving day has to equal one side.
    // Two changes during one comparison are therefore a false alarm.
    () => false,
  );
  return result;
}

function judge<T>(
  result: Comparison,
  before: T[],
  build: T[],
  after: T[],
  keyOf: (row: T) => string,
  between: (low: T | undefined, row: T, high: T) => boolean,
): void {
  const [first, middle, last] = [before, build, after].map(
    (rows) => new Map(rows.map((row) => [keyOf(row), row])),
  ) as [Map<string, T>, Map<string, T>, Map<string, T>];
  if (middle.size !== build.length) {
    result.mismatches.push(
      `the build reported ${build.length - middle.size} duplicate rows`,
    );
  }
  for (const key of new Set([
    ...first.keys(),
    ...middle.keys(),
    ...last.keys(),
  ])) {
    const [low, row, high] = [first.get(key), middle.get(key), last.get(key)];
    const [lowText, rowText, highText] = [low, row, high].map((value) =>
      JSON.stringify(value),
    );
    if (lowText === highText) {
      if (rowText === lowText) result.exact += 1;
      else result.mismatches.push(describe(key, lowText, rowText, highText));
    } else if (
      rowText === lowText ||
      rowText === highText ||
      (row && high && between(low, row, high))
    ) {
      result.growing += 1;
    } else {
      result.mismatches.push(describe(key, lowText, rowText, highText));
    }
  }
}

function rowKey(row: UsageRow): string {
  return [row.date, row.agent, row.provider, row.model, row.session].join("|");
}

function isBetween(
  low: UsageRow | undefined,
  row: UsageRow,
  high: UsageRow,
): boolean {
  // The server prices rows, so a growing row's cost must not change either.
  if (row.costUsd !== high.costUsd) return false;
  return COUNTS.every(
    (name) => (low?.[name] ?? 0) <= row[name] && row[name] <= high[name],
  );
}

function describe(
  key: string,
  before: string | undefined,
  build: string | undefined,
  after: string | undefined,
): string {
  return [
    key,
    `  installed, before: ${before ?? "missing"}`,
    `  this build:        ${build ?? "missing"}`,
    `  installed, after:  ${after ?? "missing"}`,
  ].join("\n");
}
