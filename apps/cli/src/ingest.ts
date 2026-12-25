import { readFileSync } from "node:fs";
import type { EffortRow, UsageRow } from "@workspace/usage/ingest";
import { type CollectResult, formatTable } from "./collect.ts";
import {
  deviceId,
  ensureConfigDir,
  envVar,
  ledgerPath,
  scoped,
  writePrivate,
} from "./config.ts";
import type { Context } from "./context.ts";
import { isObject, type JsonObject } from "./decode.ts";
import { request } from "./http.ts";
import { withLock } from "./lock.ts";
import { bearerToken, nowSeconds } from "./oauth.ts";

/**
 * Rows per request. Session-level rows grow with every session, so batches keep
 * each body inside the function's 4.5 MB limit and the route's 20,000 rows.
 */
const BATCH_ROWS = 5000;
const REQUEST_TIMEOUT_MS = 120_000;
/** A ledger in any other format is ignored, which means a full send. */
const LEDGER_VERSION = 1;
/**
 * Send everything at least this often, so the server heals after anything the
 * ledger cannot see (a restored database, a reset dev branch).
 */
const FULL_SYNC_SECONDS = 86_400;

/**
 * What this server has acknowledged, so a run sends only rows that differ. It is
 * only written from acknowledged batches: any doubt leaves it behind, and the
 * worst case is a resend the server ignores.
 */
export interface Ledger {
  rows: JsonObject;
  effort: JsonObject;
  /** Unix seconds of the last complete full send; 0 until one finishes. */
  fullSyncAt: number;
}

export interface IngestTarget {
  endpoint: string;
  device: string;
}

/**
 * The stored ledger, or null (a full send) when it is missing, unreadable, for
 * another endpoint or device, or a day old.
 */
export function loadLedger(
  path: string,
  { endpoint, device }: IngestTarget,
  nowSeconds: number,
): Ledger | null {
  let ledger: unknown;
  try {
    ledger = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
  if (!isObject(ledger)) return null;
  const { rows, effort, fullSyncAt } = ledger;
  if (
    ledger.version !== LEDGER_VERSION ||
    ledger.endpoint !== endpoint ||
    ledger.device !== device ||
    typeof fullSyncAt !== "number" ||
    fullSyncAt === 0 ||
    nowSeconds - fullSyncAt > FULL_SYNC_SECONDS ||
    !isObject(rows) ||
    !isObject(effort)
  ) {
    return null;
  }
  return { rows, effort, fullSyncAt };
}

function saveLedger(
  path: string,
  { endpoint, device }: IngestTarget,
  { rows, effort }: Ledger,
  fullSyncAt: number,
): void {
  writePrivate(
    path,
    JSON.stringify({
      version: LEDGER_VERSION,
      endpoint,
      device,
      fullSyncAt,
      rows,
      effort,
    }),
  );
}

function record(ledger: Ledger, payload: Payload): void {
  for (const row of payload.rows) ledger.rows[rowKey(row)] = rowValue(row);
  for (const row of payload.effortRows) ledger.effort[dayKey(row)] = row;
}

/**
 * Rows to send: those that differ from what was acknowledged, plus the token
 * rows of any effort day that changed on its own, because the server rejects a
 * body without token rows and effort rides with them.
 */
export function changedRows(
  { rows, effortRows }: CollectResult,
  ledger: Ledger,
): UsageRow[] {
  const changed = new Set(
    rows.filter(
      (row) =>
        JSON.stringify(ledger.rows[rowKey(row)]) !==
        JSON.stringify(rowValue(row)),
    ),
  );
  const covered = new Set([...changed].map(dayKey));
  const effortOnly = new Set(
    effortRows
      .filter((row) => !sameEffort(ledger.effort[dayKey(row)], row))
      .map(dayKey)
      .filter((day) => !covered.has(day)),
  );
  return rows.filter((row) => changed.has(row) || effortOnly.has(dayKey(row)));
}

function rowKey(row: UsageRow): string {
  return `${row.date}|${row.agent}|${row.provider}|${row.model}|${row.session ?? "-"}`;
}

/** Every field the server stores; `costUsd` is always null. */
function rowValue(row: UsageRow): number[] {
  return [
    row.inputTokens,
    row.outputTokens,
    row.cacheReadTokens,
    row.cacheWriteTokens,
    row.reasoningTokens,
    row.totalTokens,
    row.messages,
  ];
}

function dayKey(row: { date: string; agent: string }): string {
  return `${row.date}|${row.agent}`;
}

/** Both sides list their fields in the same order, so text compares them. */
function sameEffort(stored: unknown, row: EffortRow): boolean {
  return JSON.stringify(stored) === JSON.stringify(row);
}

export interface Payload {
  device: string;
  rows: UsageRow[];
  effortRows: EffortRow[];
}

/** Sends the full day aggregate with its token rows; no request is effort-only. */
export function buildPayload(
  device: string,
  rows: UsageRow[],
  effortRows: EffortRow[],
): Payload {
  const days = new Set(rows.map(dayKey));
  return {
    device,
    rows,
    effortRows: effortRows.filter((row) => days.has(dayKey(row))),
  };
}

export interface IngestOptions {
  dryRun?: boolean;
  /** Send every row, not only those changed since the last ingest. */
  full?: boolean;
  batchRows?: number;
}

/**
 * Sends the rows that changed since the last acknowledged ingest; the server
 * prices them. A dry run prints the payload instead and leaves the ledger alone.
 */
export async function ingest(
  context: Context,
  result: CollectResult,
  { dryRun, full = false, batchRows = BATCH_ROWS }: IngestOptions = {},
): Promise<void> {
  const { env, endpoint, origin, print } = context;
  const target = { endpoint, device: deviceId(env) };
  const path = ledgerPath(origin, env);
  if (result.rows.length === 0) {
    print("Nothing to ingest.");
    return;
  }
  print(`${formatTable(result.stats)}\n`);

  const plan = () => {
    const ledger = full ? null : loadLedger(path, target, nowSeconds());
    const rows = ledger ? changedRows(result, ledger) : result.rows;
    if (rows.length === 0) print("No changes since the last ingest.");
    return { ledger, rows, mode: ledger ? "changes" : "full" };
  };

  if (dryRun ?? Boolean(envVar(env, "DRY_RUN"))) {
    const { rows, mode } = plan();
    if (rows.length === 0) return;
    print(`Dry run: ${rows.length} rows (${mode}) → ${endpoint}`);
    print(
      JSON.stringify(
        buildPayload(target.device, rows, result.effortRows),
        null,
        2,
      ),
    );
    return;
  }

  // Held for the whole ingest, so the LaunchAgent and a manual run never
  // interleave their ledger updates.
  ensureConfigDir(env);
  await withLock(context, scoped("sent.lock", origin), async () => {
    const { ledger: stored, rows, mode } = plan();
    if (rows.length === 0) return;
    const token = await bearerToken(context);
    print(`Upserting ${formatCount(rows.length)} rows (${mode}) → ${endpoint}`);
    // A full send starts from nothing, so keys whose logs were pruned drop out.
    const ledger = stored ?? { rows: {}, effort: {}, fullSyncAt: 0 };
    for (let at = 0; at < rows.length; at += batchRows) {
      const payload = buildPayload(
        target.device,
        rows.slice(at, at + batchRows),
        result.effortRows,
      );
      await post(context, token, payload);
      // Saved per batch, so a later failure resends only what is left.
      record(ledger, payload);
      saveLedger(path, target, ledger, ledger.fullSyncAt);
    }
    if (!stored) saveLedger(path, target, ledger, nowSeconds());
    printSummary(print, rows);
  });
}

async function post(
  { endpoint, print }: Context,
  token: string,
  payload: Payload,
): Promise<void> {
  const started = performance.now();
  const { status, body } = await request(
    endpoint,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    },
    REQUEST_TIMEOUT_MS,
  );
  const detail = body.trim();
  if (status < 200 || status >= 300) {
    throw new Error(`ingest endpoint ${status}: ${detail}`);
  }
  // A login page or proxy in front of the server can answer 200 too, and the
  // ledger must only record rows the server itself accepted.
  if (!isAccepted(body)) {
    throw new Error(
      `ingest endpoint ${status}: not the expected reply: ${detail.slice(0, 200)}`,
    );
  }
  const elapsed = formatDuration(performance.now() - started);
  print(`Response: ${status} in ${elapsed} ${detail}`);
}

function isAccepted(body: string): boolean {
  try {
    const reply: unknown = JSON.parse(body);
    return isObject(reply) && reply.ok === true;
  } catch {
    return false;
  }
}

function printSummary(print: Context["print"], rows: UsageRow[]): void {
  const days = [...new Set(rows.map((row) => row.date))].sort();
  const tokens = rows.reduce((sum, row) => sum + row.totalTokens, 0);
  print("\nDone.");
  print(`  rows:    ${formatCount(rows.length)}`);
  print(`  days:    ${formatCount(days.length)}`);
  print(`  range:   ${days[0]} → ${days.at(-1)}`);
  print(`  tokens:  ${formatCount(tokens)}`);
  print("  cost:    server-priced (costUsd sent as null)");
}

export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

/** `845ms`, `2.221s` or `1m2.003s`. */
export function formatDuration(milliseconds: number): string {
  const rounded = Math.round(milliseconds);
  if (rounded < 1000) return `${rounded}ms`;
  const minutes = Math.floor(rounded / 60_000);
  const seconds = (rounded % 60_000) / 1000;
  return minutes > 0 ? `${minutes}m${seconds}s` : `${seconds}s`;
}
