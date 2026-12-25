import { statSync } from "node:fs";
import { join } from "node:path";
import { decode, isObject, type JsonObject, parseTimestamp } from "./decode.ts";
import type { EventCache, FileEvent } from "./event-cache.ts";
import { stampOf } from "./files.ts";
import { columnText, openImmutable } from "./sqlite.ts";
import {
  type Emit,
  errorMessage,
  finish,
  NOT_DETECTED,
  type Parsed,
} from "./usage-event.ts";

export function cursorDbPath(home: string): string {
  return join(
    home,
    "Library/Application Support/Cursor/User/globalStorage/state.vscdb",
  );
}

export function parseCursor(
  home: string,
  cache: EventCache,
  emit: Emit,
): Parsed {
  const path = cursorDbPath(home);
  const events: FileEvent[] = [];
  try {
    const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
    if (!stat) return NOT_DETECTED;
    const started = performance.now();
    // Opened as immutable, which never reads the write-ahead log, so the main
    // file alone decides the stamp.
    const stamp = stampOf(stat);
    const cached = cache.get(path, stamp);
    if (cached) {
      for (const event of cached) events.push(event);
    } else {
      if (!readBubbles(path, events)) return NOT_DETECTED;
      cache.set(path, stamp, events);
    }
    return {
      stats: finish("cursor", started, 1, Number(stat.size), events, emit),
      error: null,
    };
  } catch (error) {
    // Keep what was read before the failure.
    for (const event of events) emit(event);
    return { stats: null, error: errorMessage(error) };
  }
}

/** Returns false when the database has no Cursor key-value table. */
function readBubbles(path: string, events: FileEvent[]): boolean {
  const db = openImmutable(path);
  try {
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cursorDiskKV' LIMIT 1",
      )
      .get();
    if (!table) return false;

    const composers = new Map<string, JsonObject>();
    const composerRows = db
      .prepare(
        "SELECT key, value FROM cursorDiskKV WHERE key LIKE 'composerData:%'",
      )
      .iterate();
    for (const row of composerRows) {
      const id = stripPrefix(keyOf(row.key), "composerData:");
      const raw = columnText(row.value);
      if (!id || raw === null) continue;
      const composer = decode(raw, (value) => value);
      if (composer) {
        // Only these fields are read; the rest is a whole conversation.
        composers.set(id, {
          createdAt: composer.createdAt,
          modelConfig: composer.modelConfig,
        });
      }
    }

    const seen = new Set<string>();
    const bubbleRows = db
      .prepare(
        "SELECT key, value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%' ORDER BY key",
      )
      .iterate();
    for (const row of bubbleRows) {
      const key = keyOf(row.key);
      const rest = stripPrefix(key, "bubbleId:");
      const composerId = rest.slice(0, Math.max(rest.indexOf(":"), 0));
      const composer = composers.get(composerId);
      const raw = columnText(row.value);
      if (!composerId || !composer || raw === null) continue;
      const event = decode(raw, (bubble) =>
        mapCursorBubble(composerId, composer, key, bubble),
      );
      if (!event?.key || seen.has(event.key)) continue;
      seen.add(event.key);
      events.push(event);
    }
    return true;
  } finally {
    db.close();
  }
}

function keyOf(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("cursorDiskKV.key is not text");
  }
  return value;
}

function stripPrefix(value: string, prefix: string): string {
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

/**
 * Maps one `bubbleId:<composer>:<bubble>` row to a usage event. No fallback to
 * contextTokensUsed / promptTokenBreakdown: those measure how full the context
 * window is, not tokens consumed.
 */
export function mapCursorBubble(
  composerId: string,
  composer: JsonObject,
  key: string,
  bubble: JsonObject,
): FileEvent | null {
  const counts = isObject(bubble.tokenCount)
    ? bubble.tokenCount
    : bubble.tokenCounts;
  if (!isObject(counts)) return null;
  const input = looseCount(counts.inputTokens ?? counts.input);
  const output = looseCount(counts.outputTokens ?? counts.output);
  if (input === 0 && output === 0) return null;
  const bubbleId =
    looseText(bubble.bubbleId) || stripPrefix(key, `bubbleId:${composerId}:`);
  const ts = looseTime(bubble.createdAt) ?? looseTime(composer.createdAt);
  if (ts === null) return null;
  const model = cursorModelName(composer, bubble);
  return {
    key: `cursor-bubble-${composerId}-${bubbleId}`,
    ts,
    agent: "cursor",
    provider: cursorProvider(model),
    model,
    session: composerId,
    effort: null,
    tokens: { input, output, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
  };
}

export function cursorModelName(
  composer: JsonObject,
  bubble: JsonObject,
): string {
  const { modelInfo } = bubble;
  const { modelConfig } = composer;
  const names: unknown[] = [];
  if (isObject(modelInfo)) names.push(modelInfo.modelName);
  if (isObject(modelConfig)) {
    const { selectedModels } = modelConfig;
    const first: unknown = Array.isArray(selectedModels)
      ? selectedModels[0]
      : null;
    if (isObject(first)) names.push(first.modelId);
    names.push(modelConfig.modelName);
  }
  for (const name of names) {
    const model = looseText(name);
    if (model && model !== "default") return model;
  }
  return "cursor-auto";
}

export function cursorProvider(model: string): string {
  return model.toLowerCase().includes("grok") ? "xai" : "cursor";
}

// Cursor's own values vary in type between versions, so unlike the other
// parsers these readers accept what they can and default the rest.

function looseText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function looseCount(value: unknown): number {
  let number = value;
  if (typeof value === "string") {
    try {
      number = JSON.parse(value);
    } catch {
      return 0;
    }
  }
  return typeof number === "number" && Number.isFinite(number)
    ? Math.trunc(number) + 0
    : 0;
}

export function looseTime(value: unknown): number | null {
  if (typeof value === "string") return parseTimestamp(value);
  if (typeof value !== "number") return null;
  if (value > 1e12) return Math.trunc(value);
  if (value > 1e9) return Math.trunc(value) * 1000;
  return null;
}
