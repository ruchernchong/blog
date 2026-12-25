import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isObject, Malformed, parseTimestamp } from "./decode.ts";
import { listFiles, totalSize } from "./files.ts";
import {
  type Emit,
  errorMessage,
  finish,
  NOT_DETECTED,
  type Parsed,
  type UsageEvent,
} from "./usage-event.ts";

/**
 * Parses Grok CLI sessions from `~/.grok/sessions/<cwd>/<session>/usage.json`.
 *
 * Each file carries a `turns` array with per-model gross counters. Grok reports
 * `inputTokens` inclusive of cache reads and `outputTokens` inclusive of
 * reasoning, so both are netted out here to match the other parsers. The files
 * are small summaries, so they are read every time and not cached.
 */
export function parseGrok(home: string, emit: Emit): Parsed {
  const root = join(home, ".grok/sessions");
  if (!existsSync(root)) return NOT_DETECTED;
  const started = performance.now();
  const files = listFiles(root, (name) => name === "usage.json");
  if (files.length === 0) return NOT_DETECTED;
  const errors: string[] = [];
  const events: UsageEvent[] = [];
  for (const { path } of files) {
    try {
      for (const event of readUsage(path)) events.push(event);
    } catch (error) {
      errors.push(`${path}: ${errorMessage(error)}`);
    }
  }
  return {
    stats: finish(
      "grok",
      started,
      files.length,
      totalSize(files),
      events,
      emit,
    ),
    error: errors.join("\n") || null,
  };
}

function readUsage(path: string): UsageEvent[] {
  const usage: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(usage)) throw new Malformed("expected an object");
  // `<session>/usage.json`: the directory is the session.
  const session = basename(dirname(path));
  const { turns = [] } = usage;
  if (!Array.isArray(turns)) throw new Malformed("turns is not an array");
  return turns.flatMap((turn: unknown) => readTurn(turn, session));
}

function readTurn(turn: unknown, session: string): UsageEvent[] {
  if (!isObject(turn)) throw new Malformed("turn is not an object");
  const { endedAt = "", modelUsage = {} } = turn;
  if (typeof endedAt !== "string") throw new Malformed("endedAt is not text");
  if (!isObject(modelUsage)) {
    throw new Malformed("modelUsage is not an object");
  }
  const ts = parseTimestamp(endedAt);
  const events: UsageEvent[] = [];
  for (const model of Object.keys(modelUsage).sort()) {
    const counts = modelUsage[model];
    if (!isObject(counts)) throw new Malformed(`${model} is not an object`);
    const input = integer(counts.inputTokens);
    const output = integer(counts.outputTokens);
    const cacheRead = integer(counts.cachedReadTokens);
    const cacheWrite = integer(counts.cacheCreationTokens);
    const reasoning = integer(counts.reasoningTokens);
    if (!model || ts === null) continue;
    events.push({
      ts,
      agent: "grok",
      provider: "",
      model,
      session,
      effort: null,
      tokens: {
        input: Math.max(input - cacheRead, 0),
        output: Math.max(output - reasoning, 0),
        cacheRead,
        cacheWrite,
        reasoning,
      },
    });
  }
  return events;
}

/** The integer, or 0 when missing. Unlike the JSONL parsers, null is an error. */
function integer(value: unknown = 0): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Malformed("expected an integer");
  }
  return value;
}
