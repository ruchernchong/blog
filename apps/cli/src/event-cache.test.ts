import {
  appendFileSync,
  chmodSync,
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseCodex } from "./codex.ts";
import { collect } from "./collect.ts";
import {
  type EventCache,
  type FileEvent,
  NO_CACHE,
  openEventCache,
} from "./event-cache.ts";
import {
  seedClaude,
  seedCodex,
  tempHome,
  writeCursor,
  writeLog,
  writeOpencode,
} from "./test-home.ts";

const event: FileEvent = {
  key: "msg_1",
  ts: 1,
  agent: "claude",
  provider: "",
  model: "opus",
  session: "s",
  effort: "high",
  tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, reasoning: 5 },
};

const cacheFile = (home: string) => join(home, "cache/events.db");

/** Counts how many files had to be parsed. */
function counting(cache: EventCache) {
  const parsed: string[] = [];
  return {
    parsed,
    get: (path: string, stamp: string) => cache.get(path, stamp),
    set(path: string, stamp: string, events: FileEvent[]) {
      parsed.push(path);
      cache.set(path, stamp, events);
    },
    close: () => cache.close(),
  };
}

/** One full run with the cache, checked against a run without it. */
function collectCached(home: string, build = "1") {
  const cache = counting(openEventCache(cacheFile(home), build));
  const { rows, effortRows } = collect(home, cache);
  cache.close();
  const fresh = collect(home, NO_CACHE);
  expect({ rows, effortRows }).toEqual({
    rows: fresh.rows,
    effortRows: fresh.effortRows,
  });
  return { rows, parsed: cache.parsed.map((p) => p.slice(home.length + 1)) };
}

const claudeLine = (id: string, input: number, extra = {}) => ({
  timestamp: "2026-09-12T10:00:00Z",
  message: { id, model: "opus", usage: { input_tokens: input } },
  ...extra,
});

describe("openEventCache", () => {
  it("should return an entry only for the same stamp and build", () => {
    const path = cacheFile(tempHome());
    const write = openEventCache(path, "1");
    write.set("/a", "stamp", [event]);
    write.close();

    const read = openEventCache(path, "1");
    expect(read.get("/a", "stamp")).toEqual([event]);
    expect(read.get("/a", "other")).toBeNull();
    read.close();

    const rebuilt = openEventCache(path, "2");
    expect(rebuilt.get("/a", "stamp")).toBeNull();
    rebuilt.close();
  });

  it("should drop files that a run did not ask for", () => {
    const path = cacheFile(tempHome());
    const write = openEventCache(path, "1");
    write.set("/kept", "s", [event]);
    write.set("/gone", "s", [event]);
    write.close();
    const next = openEventCache(path, "1");
    next.get("/kept", "s");
    next.close();
    const read = openEventCache(path, "1");
    expect(read.get("/kept", "s")).toEqual([event]);
    expect(read.get("/gone", "s")).toBeNull();
    read.close();
  });

  it("should replace a corrupt cache", () => {
    const home = tempHome();
    const path = writeLog(home, "cache/events.db", ["garbage ".repeat(100)]);
    const cache = openEventCache(path, "1");
    cache.set("/a", "s", [event]);
    cache.close();
    const read = openEventCache(path, "1");
    expect(read.get("/a", "s")).toEqual([event]);
    read.close();
  });

  it("should keep builds apart while an older one is still running", () => {
    const path = cacheFile(tempHome());
    const older = openEventCache(path, "1");
    const newer = openEventCache(path, "2");
    newer.close();
    older.set("/a", "stamp", [event]);
    older.close();
    const next = openEventCache(path, "2");
    expect(next.get("/a", "stamp")).toBeNull();
    next.close();
  });

  it("should replace a cache damaged past its first page", () => {
    const path = cacheFile(tempHome());
    const files = Array.from({ length: 200 }, (_, i) => `/file-${i}`);
    const write = openEventCache(path, "1");
    for (const file of files) write.set(file, "s", Array(20).fill(event));
    write.close();
    const bytes = readFileSync(path);
    bytes.fill(0xff, 4096);
    writeFileSync(path, bytes);

    const damaged = openEventCache(path, "1");
    expect(files.every((file) => damaged.get(file, "s") === null)).toBe(true);
    damaged.set("/a", "s", [event]);
    expect(() => damaged.close()).toThrow();

    const replaced = openEventCache(path, "1");
    replaced.set("/a", "s", [event]);
    replaced.close();
    const read = openEventCache(path, "1");
    expect(read.get("/a", "s")).toEqual([event]);
    read.close();
  });

  it("should not delete a cache for any error other than damage", () => {
    const path = cacheFile(tempHome());
    const write = openEventCache(path, "1");
    write.set("/a", "s", [event]);
    write.close();
    // A link to a folder cannot be opened, but nothing about it is damaged.
    renameSync(path, `${path}.kept`);
    symlinkSync(dirname(path), path);
    expect(() => openEventCache(path, "1")).toThrow("EISDIR");
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
  });

  it("should be readable only by its owner", () => {
    const path = cacheFile(tempHome());
    openEventCache(path, "1").close();
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(path, "..")).mode & 0o777).toBe(0o700);
  });
});

describe("collect with a cache", () => {
  it("should parse nothing on an unchanged second run", () => {
    const home = tempHome();
    seedClaude(home);
    seedCodex(home);
    writeOpencode(home, [
      '{"role":"assistant","time":{"created":1789000000000},"tokens":{"input":1}}',
    ]);
    writeCursor(home, {
      "composerData:c": { createdAt: 1789000000000 },
      "bubbleId:c:b": { tokenCount: { inputTokens: 1 } },
    });
    expect(collectCached(home).parsed).toHaveLength(6);
    expect(collectCached(home).parsed).toEqual([]);
  });

  it("should re-read only the file that grew", () => {
    const home = tempHome();
    const path = writeLog(home, ".claude/projects/p/a.jsonl", [
      claudeLine("m1", 1),
    ]);
    writeLog(home, ".claude/projects/p/b.jsonl", [claudeLine("m2", 1)]);
    collectCached(home);
    appendFileSync(path, `\n${JSON.stringify(claudeLine("m3", 5))}`);
    const { rows, parsed } = collectCached(home);
    expect(parsed).toEqual([".claude/projects/p/a.jsonl"]);
    expect(rows.reduce((sum, row) => sum + row.inputTokens, 0)).toBe(7);
  });

  it("should notice a rewrite of the same size", () => {
    const home = tempHome();
    const path = writeLog(home, ".claude/projects/p/a.jsonl", [
      claudeLine("m1", 1),
    ]);
    collectCached(home);
    writeFileSync(path, JSON.stringify(claudeLine("m1", 9)));
    expect(collectCached(home).rows[0]?.inputTokens).toBe(9);
  });

  it("should merge a message across cached and changed files", () => {
    const home = tempHome();
    const first = writeLog(home, ".claude/projects/p/a.jsonl", [
      claudeLine("m", 3, { effort: "low" }),
    ]);
    const second = writeLog(home, ".claude/projects/p/b.jsonl", [
      claudeLine("m", 5, { effort: "high" }),
      claudeLine("other", 1),
    ]);
    collectCached(home);
    appendFileSync(second, `\n${JSON.stringify(claudeLine("m", 8))}`);
    collectCached(home);
    // The message's first owner goes away, so the next file takes it over.
    rmSync(first);
    const { rows, parsed } = collectCached(home);
    expect(parsed).toEqual([]);
    expect(rows.map((row) => [row.inputTokens, row.messages])).toEqual([
      [9, 2],
    ]);
  });

  it("should count a session once when it is archived during a run", () => {
    const home = tempHome();
    seedCodex(home);
    const cache = openEventCache(cacheFile(home), "1");
    collect(home, cache);
    cache.close();
    const live = join(home, ".codex/sessions/2026/09/12/rollout.jsonl");
    const archived = join(home, ".codex/archived_sessions/rollout.jsonl");
    // Both folders have been listed by the time the first file is asked for.
    const next = openEventCache(cacheFile(home), "1");
    writeFileSync(archived, readFileSync(live));
    const racing: EventCache = {
      get(path, stamp) {
        if (path === live) rmSync(live);
        return next.get(path, stamp);
      },
      set: (path, stamp, events) => next.set(path, stamp, events),
      close: () => next.close(),
    };
    let events = 0;
    const { error } = parseCodex(home, racing, () => {
      events += 1;
    });
    racing.close();
    expect(events).toBe(4);
    expect(error).toContain("ENOENT");
  });

  it("should see OpenCode messages that are only in the write-ahead log", () => {
    const home = tempHome();
    const message = (input: number) =>
      `{"role":"assistant","time":{"created":1789000000000},"tokens":{"input":${input}}}`;
    const path = writeOpencode(home, [message(1)]);
    const db = new DatabaseSync(path);
    try {
      db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
      const insert = db.prepare("INSERT INTO message VALUES ('ses_1', ?)");
      insert.run(message(10));
      // A log written in the last few seconds is read again, not cached.
      expect(collectCached(home).parsed).toEqual([]);
      utimesSync(`${path}-wal`, 1, 1);
      expect(collectCached(home).parsed).toHaveLength(1);
      expect(collectCached(home).parsed).toEqual([]);
      insert.run(message(100));
      expect(collectCached(home).rows[0]?.inputTokens).toBe(111);
    } finally {
      db.close();
    }
  });

  it("should skip a folder it can list but not enter", () => {
    const home = tempHome();
    seedCodex(home);
    const path = writeLog(home, ".claude/projects/locked/a.jsonl", [
      claudeLine("m1", 1),
    ]);
    writeLog(home, ".claude/projects/open/b.jsonl", [claudeLine("m2", 1)]);
    chmodSync(dirname(path), 0o600);
    try {
      const { rows } = collectCached(home);
      expect(new Set(rows.map((row) => row.agent))).toEqual(
        new Set(["claude", "codex"]),
      );
    } finally {
      chmodSync(dirname(path), 0o700);
    }
  });

  it("should re-read everything after a new build", () => {
    const home = tempHome();
    seedClaude(home);
    collectCached(home, "1");
    expect(collectCached(home, "2").parsed).toHaveLength(2);
  });
});
