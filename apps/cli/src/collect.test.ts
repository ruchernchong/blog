import type { UsageRow } from "@workspace/usage/ingest";
import { usageIngestSchema } from "@workspace/usage/ingest";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  checkTimezone,
  collect,
  formatTable,
  localDate,
  shortHash,
} from "./collect.ts";
import { NO_CACHE } from "./event-cache.ts";
import {
  seedClaude,
  seedCodex,
  seedGrok,
  tempHome,
  writeLog,
} from "./test-home.ts";

/** Buckets days at a fixed offset, so expectations hold in any timezone. */
const atOffset = (hours: number) => (ts: number) =>
  new Date(ts + hours * 3_600_000).toISOString().slice(0, 10);

const summary = (row: UsageRow) => [
  row.date,
  row.agent,
  row.provider,
  row.model,
  row.totalTokens,
  row.messages,
];

describe("collect", () => {
  it.each([
    [
      0,
      [
        ["2026-09-11", "codex", "openai", "unknown", 10, 1],
        ["2026-09-12", "claude", "anthropic", "claude-sonnet-4-5", 1365, 2],
        ["2026-09-12", "codex", "openai", "gpt-5-codex", 1320, 3],
        ["2026-09-13", "claude", "anthropic", "claude-opus-4-1", 10, 1],
      ],
    ],
    [
      // 15:59:59.999Z is 23:59:59.999, and 16:00Z is midnight the next day.
      8,
      [
        ["2026-09-11", "codex", "openai", "unknown", 10, 1],
        ["2026-09-12", "claude", "anthropic", "claude-sonnet-4-5", 1350, 1],
        ["2026-09-12", "codex", "openai", "gpt-5-codex", 1306, 2],
        ["2026-09-13", "claude", "anthropic", "claude-opus-4-1", 10, 1],
        ["2026-09-13", "claude", "anthropic", "claude-sonnet-4-5", 15, 1],
        ["2026-09-13", "codex", "openai", "gpt-5-codex", 14, 1],
      ],
    ],
    [
      -10,
      [
        ["2026-09-11", "codex", "openai", "unknown", 10, 1],
        ["2026-09-12", "claude", "anthropic", "claude-opus-4-1", 10, 1],
        ["2026-09-12", "claude", "anthropic", "claude-sonnet-4-5", 1365, 2],
        ["2026-09-12", "codex", "openai", "gpt-5-codex", 1320, 3],
      ],
    ],
  ])("should bucket days at UTC%i", (hours, want) => {
    const home = tempHome();
    seedClaude(home);
    seedCodex(home);
    const { rows } = collect(home, NO_CACHE, atOffset(hours));
    expect(rows.map(summary)).toEqual(want);
  });

  it("should produce a payload the ingest endpoint accepts", () => {
    const home = tempHome();
    seedClaude(home);
    seedCodex(home);
    seedGrok(home);
    const { rows, effortRows, agents } = collect(home, NO_CACHE);
    expect(agents).toEqual(["claude", "codex", "grok"]);
    const payload = { device: "device", rows, effortRows };
    expect(usageIngestSchema.parse(payload)).toMatchObject(payload);
  });

  it("should count each session once per day under its main effort", () => {
    const home = tempHome();
    const line = (
      id: string,
      sessionId: string,
      perTurnEffort: string | null,
      model = "opus",
    ) => ({
      timestamp: "2026-10-05T16:30:00Z",
      sessionId,
      perTurnEffort,
      message: { id, model, usage: { input_tokens: 1 } },
    });
    writeLog(home, ".claude/projects/p/s.jsonl", [
      line("a", "dominant", " HIGH "),
      line("a", "dominant", "high"), // streaming duplicate
      line("b", "dominant", "high", "sonnet"),
      line("c", "dominant", "medium"),
      line("d", "tie", "low"),
      line("e", "tie", "high"),
      line("f", "unknown", null),
    ]);
    const { effortRows } = collect(home, NO_CACHE, atOffset(8));
    expect(effortRows).toEqual([
      {
        date: "2026-10-06",
        agent: "claude",
        levels: [
          { level: "high", sessionCount: 1 },
          { level: "mixed", sessionCount: 1 },
        ],
        classifiedSessionCount: 2,
        unclassifiedSessionCount: 1,
      },
    ]);
  });

  it("should keep the other agents when one fails", () => {
    const home = tempHome();
    seedCodex(home);
    writeLog(home, ".local/share/opencode/opencode.db", ["not a database"]);
    const { agents, warnings } = collect(home, NO_CACHE);
    expect(agents).toEqual(["codex"]);
    expect(warnings).toEqual([expect.stringMatching(/^opencode: /)]);
  });
});

it("should bucket by the machine's own timezone", () => {
  const { TZ } = process.env;
  onTestFinished(() => {
    if (TZ === undefined) delete process.env.TZ;
    else process.env.TZ = TZ;
  });
  process.env.TZ = "Asia/Singapore";
  expect(localDate(Date.UTC(2026, 11, 31, 15, 59, 59))).toBe("2026-12-31");
  expect(localDate(Date.UTC(2026, 11, 31, 16))).toBe("2027-01-01");
});

it.each([
  undefined,
  "",
  "Asia/Singapore",
  ":Asia/Singapore",
  "Etc/GMT-8",
])("should accept the timezone %j", (zone) => {
  expect(() => checkTimezone(zone)).not.toThrow();
});

it.each([
  "SGT-8",
  "/etc/localtime",
  "+08",
  ":+08",
  "+08:00",
  "-0500",
])("should refuse the timezone %j", (zone) => {
  expect(() => checkTimezone(zone)).toThrow(
    `TZ: '${zone}' is not a timezone name`,
  );
});

it("should keep the hash that stored rows use", () => {
  // printf 'claude:abc' | shasum -a 256 | cut -c1-16
  expect(shortHash("claude:abc")).toBe("2ce06946efc0323c");
});

it("should align the stats table", () => {
  const lines = formatTable([
    {
      agent: "claude",
      durationMs: 12,
      files: 1,
      bytes: 1234567,
      events: 3,
      inputTokens: 1,
      outputTokens: 2,
      cacheReadTokens: 3,
      cacheWriteTokens: 4,
      reasoningTokens: 5,
    },
  ]).split("\n");
  expect(lines[0]).toMatch(/^agent {3}ms {2}files {2}bytes {4}events/);
  expect(lines[1]).toMatch(/^claude {2}12 {2}1 {6}1234567 {2}3/);
});
