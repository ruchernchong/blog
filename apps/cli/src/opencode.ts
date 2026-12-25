import { statSync } from "node:fs";
import { join } from "node:path";
import {
  count,
  decode,
  type JsonObject,
  optionalCount,
  optionalObject,
  text,
} from "./decode.ts";
import type { EventCache, FileEvent } from "./event-cache.ts";
import { stampOf } from "./files.ts";
import { columnText, openReadOnly } from "./sqlite.ts";
import {
  type Emit,
  errorMessage,
  finish,
  NOT_DETECTED,
  type Parsed,
} from "./usage-event.ts";

/**
 * SQLite writes a commit to the log just before making it visible, so a read in
 * between sees the new stamp with the old rows. Not caching a log written this
 * recently keeps that from sticking.
 */
const SETTLE_MS = 5000;

/** `$XDG_DATA_HOME/opencode/opencode.db`, falling back to `~/.local/share`. */
export function opencodeDbPath(home: string, xdgDataHome?: string): string {
  return join(
    xdgDataHome || join(home, ".local/share"),
    "opencode/opencode.db",
  );
}

export function parseOpencode(
  home: string,
  cache: EventCache,
  emit: Emit,
): Parsed {
  const path = opencodeDbPath(home, process.env.XDG_DATA_HOME);
  const events: FileEvent[] = [];
  try {
    const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
    if (!stat) return NOT_DETECTED;
    const started = performance.now();
    // New messages land in the write-ahead log first, so it counts towards the
    // stamp. Stat it before reading: a later write then changes the stamp.
    const wal = statSync(`${path}-wal`, {
      bigint: true,
      throwIfNoEntry: false,
    });
    const stamp = `${stampOf(stat)}|${wal ? stampOf(wal) : ""}`;
    const cached = cache.get(path, stamp);
    if (cached) {
      for (const event of cached) events.push(event);
    } else {
      readMessages(path, events);
      if (!wal || Date.now() - Number(wal.mtimeMs) > SETTLE_MS) {
        cache.set(path, stamp, events);
      }
    }
    return {
      stats: finish("opencode", started, 1, Number(stat.size), events, emit),
      error: null,
    };
  } catch (error) {
    // Keep what was read before the failure.
    for (const event of events) emit(event);
    return { stats: null, error: errorMessage(error) };
  }
}

function readMessages(path: string, events: FileEvent[]): void {
  const db = openReadOnly(path);
  try {
    const rows = db.prepare("SELECT session_id, data FROM message").iterate();
    for (const row of rows) {
      const session = row.session_id ?? "";
      if (typeof session !== "string") {
        throw new Error("message.session_id is not text");
      }
      const raw = columnText(row.data);
      if (!raw) continue;
      const event = decode(raw, (message) => readMessage(message, session));
      if (event) events.push(event);
    }
  } finally {
    db.close();
  }
}

function readMessage(message: JsonObject, session: string): FileEvent | null {
  const role = text(message.role);
  const provider = text(message.providerID);
  const model = text(message.modelID);
  const created = optionalCount(optionalObject(message.time)?.created);
  const usage = optionalObject(message.tokens);
  const cache = optionalObject(usage?.cache);
  const tokens = {
    input: count(usage?.input),
    output: count(usage?.output),
    cacheRead: count(cache?.read),
    cacheWrite: count(cache?.write),
    reasoning: count(usage?.reasoning),
  };
  if (role !== "assistant" || !usage || created === null) return null;
  if (Number.isNaN(new Date(created).getTime())) return null;
  tokens.output = Math.max(tokens.output - tokens.reasoning, 0);
  return {
    key: null,
    ts: created,
    agent: "opencode",
    provider: provider || "unknown",
    model: model || "unknown",
    session,
    effort: null,
    tokens,
  };
}
