import { createHash } from "node:crypto";
import type { EffortRow, UsageRow } from "@workspace/usage/ingest";
import { resolveProvider } from "@workspace/usage/providers";
import { parseClaude } from "./claude.ts";
import { parseCodex } from "./codex.ts";
import { parseCursor } from "./cursor.ts";
import type { EventCache } from "./event-cache.ts";
import { parseGrok } from "./grok.ts";
import { parseOpencode } from "./opencode.ts";
import type { Emit, Parsed, ParserStats, UsageEvent } from "./usage-event.ts";

export interface CollectResult {
  agents: string[];
  eventCount: number;
  stats: ParserStats[];
  rows: UsageRow[];
  effortRows: EffortRow[];
  warnings: string[];
}

/** Buckets a timestamp into its day in the machine's timezone. */
export function localDate(ts: number): string {
  const date = new Date(ts);
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * JavaScript only knows named timezones and quietly uses UTC for the other forms
 * TZ allows, such as "SGT-8" or a file path. That would put usage on the wrong
 * day, so stop instead. Offsets such as "+08" need their own check: `Intl` takes
 * them, but `Date` reads them as UTC or ignores them.
 */
export function checkTimezone(zone: string | undefined): void {
  if (!zone) return;
  const name = zone.replace(/^:/, "");
  try {
    if (/^[+-]/.test(name)) throw new RangeError("an offset, not a name");
    new Intl.DateTimeFormat("en", { timeZone: name });
  } catch {
    throw new Error(
      `TZ: '${zone}' is not a timezone name such as Asia/Singapore`,
    );
  }
}

/** `dateOf` is injectable so tests can pin a timezone. */
export function collect(
  home: string,
  cache: EventCache,
  dateOf: (ts: number) => string = localDate,
): CollectResult {
  const fold = new DailyFold(dateOf);
  const emit: Emit = (event) => fold.add(event);
  const result: CollectResult = {
    agents: [],
    eventCount: 0,
    stats: [],
    rows: [],
    effortRows: [],
    warnings: [],
  };
  const parsers: [name: string, run: () => Parsed][] = [
    ["claude", () => parseClaude(home, cache, emit)],
    ["codex", () => parseCodex(home, cache, emit)],
    ["opencode", () => parseOpencode(home, cache, emit)],
    ["cursor", () => parseCursor(home, cache, emit)],
    ["grok", () => parseGrok(home, emit)],
  ];
  // A failing parser (or file) is a warning, not a fatal error: the server only
  // overwrites a row when the new total is larger, so ingesting what did parse
  // never erases what an earlier run stored. It can still add to it: when the
  // file that owns a Claude message is missing, the next file with that message
  // takes it over, and the server then counts it under both sessions. Only messages
  // from 2027 whose copies name their owner are safe from this; see `claude.ts`.
  for (const [name, run] of parsers) {
    const { stats, error } = run();
    if (error) result.warnings.push(`${name}: ${error}`);
    if (!stats) continue;
    result.agents.push(stats.agent);
    result.eventCount += stats.events;
    result.stats.push(stats);
  }
  result.rows = fold.rows();
  result.effortRows = fold.effortRows();
  return result;
}

interface SessionEffort {
  date: string;
  agent: string;
  /** One vote per deduplicated request. */
  votes: Map<string, number>;
}

class DailyFold {
  readonly #dateOf: (ts: number) => string;
  readonly #rows = new Map<string, UsageRow>();
  readonly #efforts = new Map<string, SessionEffort>();
  readonly #hashes = new Map<string, string>();

  constructor(dateOf: (ts: number) => string) {
    this.#dateOf = dateOf;
  }

  add(event: UsageEvent): void {
    if (!event.model) return;
    const provider = resolveProvider(event);
    const date = this.#dateOf(event.ts);
    const session = this.#hash(event);
    // Missing session ids cannot be counted reliably, so they are left out of
    // the effort totals. Agents without effort metadata stay unclassified.
    if (session) this.#vote(date, session, event);
    const key = `${date}|${event.agent}|${provider}|${event.model}|${session ?? ""}`;
    let row = this.#rows.get(key);
    if (!row) {
      row = {
        date,
        agent: event.agent,
        provider,
        model: event.model,
        session,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        costUsd: null,
        messages: 0,
      };
      this.#rows.set(key, row);
    }
    const { input, output, cacheRead, cacheWrite, reasoning } = event.tokens;
    row.inputTokens += input;
    row.outputTokens += output;
    row.cacheReadTokens += cacheRead;
    row.cacheWriteTokens += cacheWrite;
    row.reasoningTokens += reasoning;
    row.totalTokens += input + output + cacheRead + cacheWrite + reasoning;
    row.messages += 1;
  }

  /**
   * Hashed so session ids never leave the Mac; the agent is mixed in so two
   * agents can never share one.
   */
  #hash({ agent, session }: UsageEvent): string | null {
    if (!session) return null;
    const key = `${agent}:${session}`;
    let hash = this.#hashes.get(key);
    if (!hash) {
      hash = shortHash(key);
      this.#hashes.set(key, hash);
    }
    return hash;
  }

  #vote(date: string, session: string, { agent, effort }: UsageEvent): void {
    const key = `${date}|${agent}|${session}`;
    let entry = this.#efforts.get(key);
    if (!entry) {
      entry = { date, agent, votes: new Map() };
      this.#efforts.set(key, entry);
    }
    if (effort) entry.votes.set(effort, (entry.votes.get(effort) ?? 0) + 1);
  }

  rows(): UsageRow[] {
    return [...this.#rows.values()].sort(
      (a, b) =>
        compare(a.date, b.date) ||
        compare(a.agent, b.agent) ||
        compare(a.provider, b.provider) ||
        compare(a.model, b.model) ||
        compare(a.session ?? "", b.session ?? ""),
    );
  }

  /** Each session counts once per day, under its most used effort level. */
  effortRows(): EffortRow[] {
    const days = new Map<string, EffortRow>();
    for (const { date, agent, votes } of this.#efforts.values()) {
      const key = `${date}|${agent}`;
      let day = days.get(key);
      if (!day) {
        day = {
          date,
          agent,
          levels: [],
          classifiedSessionCount: 0,
          unclassifiedSessionCount: 0,
        };
        days.set(key, day);
      }
      const level = dominantEffort(votes);
      if (level === null) {
        day.unclassifiedSessionCount += 1;
        continue;
      }
      day.classifiedSessionCount += 1;
      const known = day.levels.find((entry) => entry.level === level);
      if (known) known.sessionCount += 1;
      else day.levels.push({ level, sessionCount: 1 });
    }
    const rows = [...days.values()];
    for (const row of rows) {
      row.levels.sort((a, b) => compare(a.level, b.level));
    }
    return rows.sort(
      (a, b) => compare(a.date, b.date) || compare(a.agent, b.agent),
    );
  }
}

/** The level with the most votes, "mixed" on a tie, or null without votes. */
function dominantEffort(votes: Map<string, number>): string | null {
  let winner: string | null = null;
  let most = 0;
  for (const [level, votesForLevel] of votes) {
    if (votesForLevel > most) {
      winner = level;
      most = votesForLevel;
    } else if (votesForLevel === most) {
      winner = "mixed";
    }
  }
  return winner;
}

/** First 8 bytes of the SHA-256, as hex. */
export function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatTable(stats: ParserStats[]): string {
  const table = [
    [
      "agent",
      "ms",
      "files",
      "bytes",
      "events",
      "input",
      "output",
      "cacheRead",
      "cacheWrite",
      "reasoning",
    ],
    ...stats.map((s) =>
      [
        s.agent,
        s.durationMs,
        s.files,
        s.bytes,
        s.events,
        s.inputTokens,
        s.outputTokens,
        s.cacheReadTokens,
        s.cacheWriteTokens,
        s.reasoningTokens,
      ].map(String),
    ),
  ];
  const widths = table.reduce<number[]>(
    (max, row) => row.map((cell, i) => Math.max(cell.length, max[i] ?? 0)),
    [],
  );
  return table
    .map((row) => row.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  "))
    .join("\n");
}
