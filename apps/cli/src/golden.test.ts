import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { collect } from "./collect.ts";
import { type EventCache, NO_CACHE, openEventCache } from "./event-cache.ts";
import { opencodeDbPath } from "./opencode.ts";
import {
  seedClaude,
  seedCodex,
  seedGrok,
  tempHome,
  writeCursor,
  writeLog,
  writeOpencode,
} from "./test-home.ts";

const GOLDEN = join(import.meta.dirname, "golden.json");

/**
 * A home covering the rules that decide a row's identity and counts. The server
 * never lowers a total and adds up sessions, so a change to any of these would
 * count usage twice for good.
 */
function seedHome(home: string): void {
  seedClaude(home);
  seedCodex(home);
  seedGrok(home);

  const claude = (
    id: string,
    sessionId: unknown,
    usage: object,
    extra = {},
  ) => ({
    timestamp: "2026-10-05T10:00:00Z",
    sessionId,
    message: { id, model: "opus", usage },
    ...extra,
  });
  // Two sessions on one day, one of them again two days later.
  writeLog(home, ".claude/projects/p/a.jsonl", [
    claude("a1", "one", { input_tokens: 1 }, { effort: "low" }),
    claude("a1", "one", { input_tokens: 1 }, { effort: "high" }),
    claude("a2", "two", { input_tokens: 10 }, { effort: "low" }),
    claude(
      "a3",
      "one",
      { input_tokens: 100 },
      {
        timestamp: "2026-10-07T10:00:00Z",
        effort: "low",
      },
    ),
    // Each field keeps its own largest value, and thinking never exceeds output.
    ...[
      [50, 2, 1, 0],
      [60, 7, 9, 8],
      [40, 3, 4, 5],
    ].map(([output, read, write, thinking]) =>
      claude("a4", "merge", {
        output_tokens: output,
        cache_read_input_tokens: read,
        cache_creation_input_tokens: write,
        output_tokens_details: { thinking_tokens: thinking },
      }),
    ),
    claude("a5", "clamp", {
      output_tokens: 3,
      output_tokens_details: { thinking_tokens: 5 },
    }),
    // Wrongly typed, so dropped.
    claude("a6", 5, { input_tokens: 1000 }),
    claude("a7", "one", { input_tokens: 1000 }, { uuid: 5 }),
  ]);
  writeLog(
    home,
    "Library/Developer/Xcode/CodingAssistant/ClaudeAgentConfig/projects/p/x.jsonl",
    [claude("x1", null, { input_tokens: 3 })],
  );

  const codex = (last: object, total?: object, timestamp?: string) => ({
    timestamp: timestamp ?? "2026-10-05T10:00:00Z",
    payload: {
      type: "token_count",
      info: { last_token_usage: last, total_token_usage: total },
    },
  });
  writeLog(home, ".codex/sessions/models.jsonl", [
    codex({ input_tokens: 1 }), // before any model, so the first one owns it
    { type: "session_meta", payload: { model: "gpt-first" } },
    codex({ input_tokens: 2 }, { input_tokens: 2 }),
    { type: "turn_context", payload: { model: "gpt-last", effort: "high" } },
    // A repeat counts only when one of the four totals moved.
    ...[
      {},
      { cached_input_tokens: 1 },
      { cached_input_tokens: 1, output_tokens: 1 },
      { cached_input_tokens: 1, output_tokens: 1, reasoning_output_tokens: 1 },
    ].map((total, i) =>
      codex({ input_tokens: 4 << i }, { input_tokens: 2, ...total }),
    ),
    // A bad time still records its total, so the repeat after it is skipped.
    codex({ input_tokens: 64 }, { input_tokens: 99 }, "bad"),
    codex({ input_tokens: 128 }, { input_tokens: 99 }),
  ]);
  writeLog(
    home,
    "Library/Developer/Xcode/CodingAssistant/codex/sessions/xcode.jsonl",
    [codex({ input_tokens: 5 })],
  );

  const time = { created: Date.UTC(2026, 9, 5, 10) };
  writeOpencode(home, [
    ...["openai", "anthropic"].map((providerID) =>
      JSON.stringify({
        role: "assistant",
        providerID,
        modelID: "shared",
        time,
        tokens: { input: 1, output: 9, reasoning: 4, cache: { read: 2 } },
      }),
    ),
  ]);

  // A message without a session stays a row without one.
  const db = new DatabaseSync(opencodeDbPath(home));
  db.prepare("INSERT INTO message VALUES (NULL, ?)").run(
    JSON.stringify({ role: "assistant", time, tokens: { input: 70 } }),
  );
  db.close();

  const createdAt = Date.UTC(2026, 9, 5, 10);
  const bubble = (input: number, output: number, bubbleId = "same") => ({
    bubbleId,
    tokenCount: { inputTokens: input, outputTokens: output },
  });
  writeCursor(home, {
    "composerData:c1": { createdAt },
    "composerData:c2": { createdAt, modelConfig: { modelName: "grok-4" } },
    // The same bubble id in two composers is two bubbles.
    "bubbleId:c1:1": bubble(1, 0),
    "bubbleId:c2:1": bubble(0, 2),
  });

  writeLog(home, ".grok/sessions/x/clamp/usage.json", [
    {
      turns: [
        {
          endedAt: "2026-10-05T10:00:00Z",
          modelUsage: {
            "grok-4": {
              inputTokens: 1,
              cachedReadTokens: 5,
              outputTokens: 1,
              reasoningTokens: 5,
              cacheCreationTokens: 3,
            },
          },
        },
      ],
    },
  ]);
  writeLog(home, ".grok/sessions/x/null/usage.json", [
    '{"turns":[{"endedAt":"2026-10-05T10:00:00Z","modelUsage":{"m":{"inputTokens":null}}}]}',
  ]);
  writeLog(home, ".grok/sessions/x/other/ignored.json", [
    '{"turns":[{"endedAt":"2026-10-05T10:00:00Z","modelUsage":{"m":{"inputTokens":7}}}]}',
  ]);
}

/**
 * The expected rows were captured from v1.66.6, the Rust collector this replaced,
 * so stored history and new rows keep the same identity. Only change them for a
 * deliberate change to what is counted.
 */
it("should report every field as v1.66.6 did", () => {
  const home = tempHome();
  seedHome(home);
  const singapore = (ts: number) =>
    new Date(ts + 8 * 3_600_000).toISOString().slice(0, 10);
  const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
  const check = (cache: EventCache) => {
    const { rows, effortRows } = collect(home, cache, singapore);
    cache.close();
    expect({ rows, effortRows }).toEqual(golden);
  };
  check(NO_CACHE);
  // Installed runs use the cache, so filling it and reading it back must agree.
  const path = join(home, "cache/events.db");
  check(openEventCache(path, "1"));
  const filled = openEventCache(path, "1");
  const missed: string[] = [];
  check({
    get: (file, stamp) => filled.get(file, stamp),
    set: (file) => missed.push(file),
    close: () => filled.close(),
  });
  expect(missed).toEqual([]);
});
