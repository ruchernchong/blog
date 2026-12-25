import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseClaude } from "./claude.ts";
import { parseCodex } from "./codex.ts";
import {
  cursorDbPath,
  cursorModelName,
  cursorProvider,
  looseCount,
  looseTime,
  parseCursor,
} from "./cursor.ts";
import { NO_CACHE } from "./event-cache.ts";
import { parseGrok } from "./grok.ts";
import { opencodeDbPath, parseOpencode } from "./opencode.ts";
import {
  counts,
  run,
  seedClaude,
  seedCodex,
  seedGrok,
  tempHome,
  writeCursor,
  writeLog,
  writeOpencode,
} from "./test-home.ts";

const claude = (home: string) =>
  run((emit) => parseClaude(home, NO_CACHE, emit));
const codex = (home: string) => run((emit) => parseCodex(home, NO_CACHE, emit));
const opencode = (home: string) =>
  run((emit) => parseOpencode(home, NO_CACHE, emit));
const cursor = (home: string) =>
  run((emit) => parseCursor(home, NO_CACHE, emit));
const grok = (home: string) => run((emit) => parseGrok(home, emit));

it("should detect no agents in an empty home", () => {
  for (const parse of [claude, codex, opencode, cursor, grok]) {
    expect(parse(tempHome())).toEqual({ stats: null, error: null, events: [] });
  }
});

describe("parseClaude", () => {
  it("should read its fixtures", () => {
    const home = tempHome();
    seedClaude(home);
    const { events, stats, error } = claude(home);
    expect(error).toBeNull();
    expect(
      events.map((e) => [
        new Date(e.ts).toISOString(),
        e.model,
        e.session,
        counts(e),
      ]),
    ).toEqual([
      [
        "2026-09-12T15:30:00.000Z",
        "claude-sonnet-4-5",
        "session",
        [100, 30, 1000, 200, 20],
      ],
      [
        "2026-09-12T16:30:00.000Z",
        "claude-sonnet-4-5",
        "session",
        [10, 5, 0, 0, 0],
      ],
      [
        "2026-09-13T01:00:00.000Z",
        "claude-opus-4-1",
        "sess-opus",
        [1, 2, 3, 4, 0],
      ],
    ]);
    expect(stats).toMatchObject({
      files: 2,
      events: 3,
      inputTokens: 111,
      outputTokens: 37,
      cacheReadTokens: 1003,
      cacheWriteTokens: 204,
      reasoningTokens: 20,
    });
  });

  const line = (
    ids: { message?: string; request?: string; uuid?: string },
    input: number,
    timestamp = "2026-09-12T10:00:00Z",
  ) => ({
    timestamp,
    requestId: ids.request ?? "",
    uuid: ids.uuid ?? "",
    message: {
      id: ids.message ?? "",
      model: "claude-sonnet-4-5",
      usage: { input_tokens: input },
    },
  });

  it.each([
    [
      "count one message id once",
      [line({ message: "m" }, 10), line({ message: "m" }, 10)],
      [10],
    ],
    [
      "keep the largest streamed usage",
      [
        line({ message: "m" }, 10),
        line({ message: "m" }, 99),
        line({ message: "m" }, 50),
      ],
      [99],
    ],
    [
      "fall back to the request id",
      [
        line({ request: "r", uuid: "1" }, 10),
        line({ request: "r", uuid: "2" }, 10),
      ],
      [10],
    ],
    [
      "fall back to the uuid",
      [line({ uuid: "1" }, 10), line({ uuid: "1" }, 10)],
      [10],
    ],
    [
      "prefer the message id over the request id",
      [
        line({ message: "a", request: "r" }, 10),
        line({ message: "b", request: "r" }, 5),
      ],
      [10, 5],
    ],
    [
      "not reserve the id of a skipped line",
      [line({ message: "m" }, 99, "bad"), line({ message: "m" }, 10)],
      [10],
    ],
    ["never merge lines without ids", [line({}, 10), line({}, 10)], [10, 10]],
  ])("should %s", (_name, lines, want) => {
    const home = tempHome();
    writeLog(home, ".claude/projects/p/s.jsonl", lines);
    expect(claude(home).events.map((e) => e.tokens.input)).toEqual(want);
  });

  it("should give a message in two files to the first file", () => {
    const home = tempHome();
    // The session, model and date are all part of the row's key on the server.
    const later = line({ message: "m" }, 9, "2026-09-14T10:00:00Z");
    later.message.model = "claude-opus-4-1";
    writeLog(home, ".claude/projects/p/b.jsonl", [later]);
    writeLog(home, ".claude/projects/p/a.jsonl", [line({ message: "m" }, 5)]);
    expect(
      claude(home).events.map((e) => [
        e.session,
        e.model,
        new Date(e.ts).toISOString(),
        e.tokens.input,
      ]),
    ).toEqual([["a", "claude-sonnet-4-5", "2026-09-12T10:00:00.000Z", 9]]);
  });

  describe("a copied message", () => {
    const sent = (timestamp: string, extra = {}) => ({
      ...line({ message: "m" }, 5, timestamp),
      sessionId: "original",
      ...extra,
    });
    const copy = (timestamp: string, requestSessionId: unknown) =>
      sent(timestamp, { sessionId: "copy", requestSessionId });
    const sessions = (home: string) =>
      claude(home).events.map((e) => [e.session, e.tokens.input]);

    it("should stay in its original session, even once that log is gone", () => {
      const home = tempHome();
      const time = "2027-01-01T00:00:00Z";
      const original = writeLog(home, ".claude/projects/p/z.jsonl", [
        sent(time),
      ]);
      expect(sessions(home)).toEqual([["original", 5]]);
      // Its name sorts first, so it is read before the original.
      writeLog(home, ".claude/projects/p/a.jsonl", [
        copy(time, "original"),
        {
          ...copy(time, undefined),
          message: { ...sent(time).message, id: "n" },
        },
      ]);
      const both = [
        ["original", 5],
        ["copy", 5],
      ];
      expect(sessions(home)).toEqual(both);
      rmSync(original);
      expect(sessions(home)).toEqual(both);
    });

    it.each([
      ["sent before 2027", "2026-12-31T23:59:59.999Z", "original"],
      ["without an owner", "2027-01-01T00:00:00Z", undefined],
      ["with an empty owner", "2027-01-01T00:00:00Z", ""],
      ["with an unknown kind of owner", "2027-01-01T00:00:00Z", { id: 1 }],
    ])("should go to the first file when %s", (_name, time, owner) => {
      const home = tempHome();
      writeLog(home, ".claude/projects/p/z.jsonl", [sent(time)]);
      writeLog(home, ".claude/projects/p/a.jsonl", [copy(time, owner)]);
      expect(sessions(home)).toEqual([["copy", 5]]);
    });
  });

  it("should prefer per-turn effort and take it from later streamed lines", () => {
    const home = tempHome();
    const effort = (
      message: string,
      perTurnEffort?: string,
      level?: string,
    ) => ({
      ...line({ message }, 1),
      perTurnEffort,
      effort: level,
    });
    writeLog(home, ".claude/projects/p/s.jsonl", [
      effort("a"),
      effort("a", "high", "low"),
      effort("a"),
      effort("b", undefined, "xhigh"),
      effort("c"),
    ]);
    expect(claude(home).events.map((e) => e.effort)).toEqual([
      "high",
      "xhigh",
      null,
    ]);
  });

  it("should drop a line with a wrongly typed field", () => {
    const home = tempHome();
    const good = line({ message: "a" }, 1);
    writeLog(home, ".claude/projects/p/s.jsonl", [
      good,
      { ...line({ message: "b" }, 1), effort: 3 },
      {
        ...good,
        message: { id: "c", model: "m", usage: { input_tokens: "10" } },
      },
    ]);
    expect(claude(home).events).toHaveLength(1);
  });
});

describe("parseCodex", () => {
  it("should read its fixtures", () => {
    const home = tempHome();
    seedCodex(home);
    const { events, stats, error } = codex(home);
    expect(error).toBeNull();
    expect(
      events.map((e) => [
        new Date(e.ts).toISOString(),
        e.model,
        e.session,
        counts(e),
      ]),
    ).toEqual([
      // Logged before the first turn_context, so it takes the first model.
      ["2026-09-12T15:00:00.500Z", "gpt-5-codex", "rollout", [4, 2, 0, 0, 0]],
      [
        "2026-09-12T15:59:59.999Z",
        "gpt-5-codex",
        "rollout",
        [200, 100, 800, 0, 200],
      ],
      // Subtractions clamp at zero.
      ["2026-09-12T16:00:00.000Z", "gpt-5-codex", "rollout", [0, 0, 10, 0, 4]],
      // The model does not leak across files.
      ["2026-09-11T10:00:00.000Z", "unknown", "early", [7, 3, 0, 0, 0]],
    ]);
    expect(stats).toMatchObject({ files: 2, events: 4, inputTokens: 211 });
  });

  it("should follow turn_context effort and skip repeated totals", () => {
    const home = tempHome();
    const context = (effort?: string) => ({
      type: "turn_context",
      payload: { model: "gpt", effort },
    });
    const usage = (total: number) => ({
      timestamp: "2026-10-06T00:00:00Z",
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: { input_tokens: 1 },
          total_token_usage: { input_tokens: total },
        },
      },
    });
    writeLog(home, ".codex/sessions/s.jsonl", [
      context("ULTRA"),
      usage(1),
      usage(1),
      context("low"),
      usage(2),
      context(),
      usage(3),
    ]);
    expect(codex(home).events.map((e) => e.effort)).toEqual([
      "ultra",
      "low",
      null,
    ]);
  });
});

describe("parseOpencode", () => {
  const time = { created: Date.UTC(2026, 8, 12, 12) };

  it("should read what counts and skip the rest", () => {
    const home = tempHome();
    writeOpencode(home, [
      JSON.stringify({
        role: "assistant",
        providerID: "anthropic",
        modelID: "claude-sonnet-4-5",
        time,
        tokens: {
          input: 10,
          output: 20,
          reasoning: 5,
          cache: { read: 30, write: 40 },
        },
      }),
      '{"role":"user","time":{"created":1},"tokens":{"input":99}}',
      "{not json",
      null,
      "",
      '{"role":"assistant","tokens":{"input":99}}',
      '{"role":"assistant","time":{"created":1}}',
      JSON.stringify({
        role: "assistant",
        time,
        tokens: { output: 3, reasoning: 9 },
      }),
    ]);
    const { events, stats, error } = opencode(home);
    expect(error).toBeNull();
    expect(
      events.map((e) => [e.ts, e.provider, e.model, e.session, counts(e)]),
    ).toEqual([
      [
        time.created,
        "anthropic",
        "claude-sonnet-4-5",
        "ses_1",
        [10, 15, 30, 40, 5],
      ],
      [time.created, "unknown", "unknown", "ses_1", [0, 0, 0, 0, 9]],
    ]);
    expect(stats).toMatchObject({ files: 1, events: 2 });
  });

  // Only Bun on macOS needs the fallback, so this proves nothing under Vitest.
  // `pnpm compile` runs the tests on Bun first.
  it("should read a write-ahead-log database without its side files", () => {
    const home = tempHome();
    const path = writeOpencode(home, [
      JSON.stringify({ role: "assistant", time, tokens: { input: 1 } }),
    ]);
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL");
    db.close();
    for (const suffix of ["-wal", "-shm"])
      rmSync(path + suffix, { force: true });
    expect(opencode(home)).toMatchObject({ error: null, stats: { events: 1 } });
  });

  it("should report an unreadable database as a warning", () => {
    const home = tempHome();
    writeLog(home, ".local/share/opencode/opencode.db", ["not a database"]);
    const { stats, error } = opencode(home);
    expect(stats).toBeNull();
    expect(error).toBeTruthy();
  });

  it("should use XDG_DATA_HOME when it is set", () => {
    expect(opencodeDbPath("/home/user")).toBe(
      "/home/user/.local/share/opencode/opencode.db",
    );
    expect(opencodeDbPath("/home/user", "/xdg")).toBe(
      "/xdg/opencode/opencode.db",
    );
  });
});

describe("parseCursor", () => {
  const composerTime = Date.UTC(2026, 8, 12, 15);
  const bubbleTime = Date.UTC(2026, 8, 12, 15, 30);

  it("should read what counts and skip the rest", () => {
    const home = tempHome();
    writeCursor(home, {
      "composerData:c1": {
        createdAt: composerTime,
        modelConfig: { modelName: "claude-4-sonnet" },
      },
      "bubbleId:c1:b1": {
        bubbleId: "b1",
        createdAt: bubbleTime,
        tokenCount: { inputTokens: 100, outputTokens: 20 },
        modelInfo: { modelName: "gpt-5" },
      },
      // Same bubbleId as b1, so it is deduplicated.
      "bubbleId:c1:b3": {
        bubbleId: "b1",
        tokenCount: { inputTokens: 999, outputTokens: 999 },
      },
      "bubbleId:c1:b5": { tokenCounts: { input: "7", output: 3 } },
      // Context-window meters are not usage.
      "composerData:c2": { createdAt: composerTime, contextTokensUsed: 500 },
      "bubbleId:c2:x": { text: "no tokens" },
      // Neither the composer nor the bubble has a time.
      "composerData:c4": {},
      "bubbleId:c4:b1": { tokenCount: { inputTokens: 5, outputTokens: 5 } },
      "composerData:bad": "not json",
      "bubbleId:malformed": { tokenCount: { inputTokens: 1 } },
      "bubbleId:orphan:z": { tokenCount: { inputTokens: 1000 } },
      "ItemTable:other": {},
    });
    const { events, stats, error } = cursor(home);
    expect(error).toBeNull();
    expect(
      events.map((e) => [e.ts, e.provider, e.model, e.session, counts(e)]),
    ).toEqual([
      [bubbleTime, "cursor", "gpt-5", "c1", [100, 20, 0, 0, 0]],
      [composerTime, "cursor", "claude-4-sonnet", "c1", [7, 3, 0, 0, 0]],
    ]);
    expect(stats).toMatchObject({ files: 1, events: 2, inputTokens: 107 });
  });

  it("should not detect a database without Cursor's table", () => {
    const home = tempHome();
    mkdirSync(dirname(cursorDbPath(home)), { recursive: true });
    const db = new DatabaseSync(cursorDbPath(home));
    db.exec("CREATE TABLE ItemTable (key TEXT, value BLOB)");
    db.close();
    expect(cursor(home)).toEqual({ stats: null, error: null, events: [] });
  });

  it.each([
    [{ modelName: "claude" }, { modelName: "gpt-5" }, "gpt-5"],
    [
      { selectedModels: [{ modelId: "grok-code" }], modelName: "claude" },
      { modelName: "default" },
      "grok-code",
    ],
    [
      { selectedModels: [{ modelId: "default" }], modelName: "claude" },
      undefined,
      "claude",
    ],
    [{ modelName: "default" }, undefined, "cursor-auto"],
    [undefined, undefined, "cursor-auto"],
  ])("should name the model from %j and %j", (modelConfig, modelInfo, want) => {
    expect(cursorModelName({ modelConfig }, { modelInfo })).toBe(want);
  });

  it("should bill grok models to xAI", () => {
    expect(["Grok-4", "claude-4-sonnet"].map(cursorProvider)).toEqual([
      "xai",
      "cursor",
    ]);
  });

  it("should read counts and times loosely", () => {
    expect(
      [12.9, 34, "42", "7.8", "abc", undefined, true].map(looseCount),
    ).toEqual([12, 34, 42, 7, 0, 0, 0]);
    expect(
      [
        bubbleTime,
        bubbleTime / 1000,
        "2026-09-12T15:30:00Z",
        12345,
        "yesterday",
        undefined,
      ].map(looseTime),
    ).toEqual([bubbleTime, bubbleTime, bubbleTime, null, null, null]);
  });
});

describe("parseGrok", () => {
  it("should read its fixtures", () => {
    const home = tempHome();
    seedGrok(home);
    const { events, stats, error } = grok(home);
    expect(error).toBeNull();
    expect(
      events.map((e) => [
        new Date(e.ts).toISOString(),
        e.model,
        e.session.slice(-1),
        counts(e),
      ]),
    ).toEqual([
      [
        "2026-09-13T03:49:53.800Z",
        "grok-4.6-build",
        "1",
        [56450, 2477, 265600, 0, 4439],
      ],
      ["2026-09-13T04:10:00.000Z", "grok-4.5", "2", [10, 5, 0, 0, 0]],
      ["2026-09-13T04:10:00.000Z", "grok-4.6-build", "2", [1000, 100, 0, 0, 0]],
    ]);
    expect(stats).toMatchObject({ files: 2, events: 3 });
  });

  it("should warn about a broken file and keep the rest", () => {
    const home = tempHome();
    seedGrok(home);
    writeLog(home, ".grok/sessions/x/broken/usage.json", ["{not json"]);
    const { events, error } = grok(home);
    expect(events).toHaveLength(3);
    expect(error).toContain("broken/usage.json");
  });
});
