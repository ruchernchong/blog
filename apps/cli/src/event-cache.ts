import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  rmSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { UsageEvent } from "./usage-event.ts";

/** A usage event as read from one file, before events are merged across files. */
export interface FileEvent extends UsageEvent {
  /** Identifies the same request logged in several files; null when it has no id. */
  key: string | null;
}

/**
 * Remembers what each log file contained, so a run only parses files that
 * changed. A lost or wrong-version cache costs one full parse, nothing else.
 */
export interface EventCache {
  /** Returns new objects each time, because callers change them. */
  get(path: string, stamp: string): FileEvent[] | null;
  /** Copies `events` before returning, because callers change them afterwards. */
  set(path: string, stamp: string, events: FileEvent[]): void;
  /** Saves new entries and drops files that were not asked for in this run. */
  close(): void;
}

export const NO_CACHE: EventCache = {
  get: () => null,
  set: () => {},
  close: () => {},
};

/** The cached events, or the result of `parse`, which is then cached. */
export function cachedEvents(
  cache: EventCache,
  file: { path: string; stamp: string },
  parse: () => FileEvent[],
): FileEvent[] {
  const hit = cache.get(file.path, file.stamp);
  // A file moved while the folders were being listed is in the list twice.
  // Codex does this when it archives a session. Parsing the old path fails, so
  // using its cached copy would count the session twice.
  if (hit && existsSync(file.path)) return hit;
  const events = parse();
  cache.set(file.path, file.stamp, events);
  return events;
}

/**
 * Opens the cache at `path`. `build` identifies the parser code and is part of
 * every entry, so a parser fix always re-reads the logs, even when an older
 * build is still running. A damaged cache is replaced; one that is only locked
 * belongs to another run, so that error stands.
 */
export function openEventCache(path: string, build: string): EventCache {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    return new SqliteEventCache(path, build);
  } catch (error) {
    if (!isDamaged(error)) throw error;
    removeCache(path);
    return new SqliteEventCache(path, build);
  }
}

const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

function isDamaged(error: unknown): boolean {
  if (!(error instanceof Error) || !("errcode" in error)) return false;
  return error.errcode === SQLITE_CORRUPT || error.errcode === SQLITE_NOTADB;
}

function removeCache(path: string): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }
}

class SqliteEventCache implements EventCache {
  readonly #path: string;
  readonly #build: string;
  readonly #db: DatabaseSync;
  readonly #select: StatementSync;
  readonly #used = new Set<string>();
  readonly #added: { path: string; stamp: string; data: string }[] = [];

  constructor(path: string, build: string) {
    this.#path = path;
    this.#build = build;
    // The cache holds session ids and folder names, so keep it private. SQLite
    // gives its -wal and -shm files the same mode.
    closeSync(openSync(path, "a", 0o600));
    chmodSync(path, 0o600);
    this.#db = new DatabaseSync(path, { timeout: 5000 });
    try {
      this.#db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS file (
          path TEXT PRIMARY KEY, stamp TEXT NOT NULL, data TEXT NOT NULL
        ) WITHOUT ROWID;
      `);
      this.#select = this.#db.prepare(
        "SELECT data FROM file WHERE path = ? AND stamp = ?",
      );
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  get(path: string, stamp: string): FileEvent[] | null {
    this.#used.add(path);
    try {
      const data = this.#select.get(path, this.#version(stamp))?.data;
      return typeof data === "string" ? unpack(data) : null;
    } catch {
      // A damaged entry is a miss, so the log itself is read instead.
      return null;
    }
  }

  set(path: string, stamp: string, events: FileEvent[]): void {
    this.#used.add(path);
    this.#added.push({
      path,
      stamp: this.#version(stamp),
      data: pack(events),
    });
  }

  close(): void {
    try {
      const stale: string[] = [];
      for (const { path } of this.#db.prepare("SELECT path FROM file").all()) {
        if (typeof path === "string" && !this.#used.has(path)) stale.push(path);
      }
      if (this.#added.length === 0 && stale.length === 0) return;
      this.#transaction(() => {
        const insert = this.#db.prepare(
          "INSERT OR REPLACE INTO file (path, stamp, data) VALUES (?, ?, ?)",
        );
        for (const { path, stamp, data } of this.#added) {
          insert.run(path, stamp, data);
        }
        const remove = this.#db.prepare("DELETE FROM file WHERE path = ?");
        for (const path of stale) remove.run(path);
      });
    } catch (error) {
      if (isDamaged(error)) removeCache(this.#path);
      throw error;
    } finally {
      this.#db.close();
    }
  }

  #version(stamp: string): string {
    return `${this.#build}|${stamp}`;
  }

  #transaction(write: () => void): void {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      write();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }
}

type PackedEvent = [
  key: string | null,
  ts: number,
  agent: string,
  provider: string,
  model: string,
  session: string,
  effort: string | null,
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite: number,
  reasoning: number,
];

function pack(events: FileEvent[]): string {
  return JSON.stringify(
    events.map(
      ({ key, ts, agent, provider, model, session, effort, tokens }) =>
        [
          key,
          ts,
          agent,
          provider,
          model,
          session,
          effort,
          tokens.input,
          tokens.output,
          tokens.cacheRead,
          tokens.cacheWrite,
          tokens.reasoning,
        ] satisfies PackedEvent,
    ),
  );
}

function unpack(data: string): FileEvent[] {
  return (JSON.parse(data) as PackedEvent[]).map((event) => ({
    key: event[0],
    ts: event[1],
    agent: event[2],
    provider: event[3],
    model: event[4],
    session: event[5],
    effort: event[6],
    tokens: {
      input: event[7],
      output: event[8],
      cacheRead: event[9],
      cacheWrite: event[10],
      reasoning: event[11],
    },
  }));
}
