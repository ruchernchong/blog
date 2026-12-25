import { existsSync, readFileSync } from "node:fs";
import type { EffortRow, UsageRow } from "@workspace/usage/ingest";
import { describe, expect, it } from "vitest";
import type { CollectResult } from "./collect.ts";
import { ledgerPath } from "./config.ts";
import {
  changedRows,
  formatCount,
  formatDuration,
  ingest,
  loadLedger,
} from "./ingest.ts";
import { fakeContext, fakeServer, signIn } from "./test-context.ts";
import { tempHome, writeLog } from "./test-home.ts";

const target = {
  endpoint: "https://ruchern.dev/api/usage/ingest",
  device: "d",
};
const now = 1_000_000;

const row = (date: string, model: string, inputTokens: number): UsageRow => ({
  date,
  agent: "claude",
  provider: "anthropic",
  model,
  session: "s",
  inputTokens,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
  totalTokens: inputTokens,
  costUsd: null,
  messages: 1,
});

const effort = (date: string, sessionCount: number): EffortRow => ({
  date,
  agent: "claude",
  levels: [{ level: "high", sessionCount }],
  classifiedSessionCount: sessionCount,
  unclassifiedSessionCount: 0,
});

const result = (rows: UsageRow[], effortRows: EffortRow[]): CollectResult => ({
  agents: ["claude"],
  eventCount: rows.length,
  stats: [],
  rows,
  effortRows,
  warnings: [],
});

/** The saved file, as earlier versions wrote it too. */
const stored = {
  version: 1,
  endpoint: target.endpoint,
  device: target.device,
  fullSyncAt: now - 60,
  rows: {
    "2026-09-01|claude|anthropic|opus|s": [5, 0, 0, 0, 0, 5, 1],
    "2026-09-02|claude|anthropic|opus|s": [7, 0, 0, 0, 0, 7, 1],
  },
  effort: {
    "2026-09-01|claude": effort("2026-09-01", 1),
    "2026-09-02|claude": effort("2026-09-02", 1),
  },
};

describe("loadLedger", () => {
  const load = (ledger: unknown) =>
    loadLedger(writeLog(tempHome(), "sent.json", [ledger]), target, now);

  it("should read the installed collector's ledger", () => {
    const { rows, effort, fullSyncAt } = stored;
    expect(load(stored)).toEqual({ rows, effort, fullSyncAt });
  });

  it.each([
    ["another version", { version: 2 }],
    ["another endpoint", { endpoint: "https://blog.localhost" }],
    ["another device", { device: "other" }],
    ["a day-old full send", { fullSyncAt: now - 86_401 }],
    ["an unfinished full send", { fullSyncAt: 0 }],
    ["missing rows", { rows: undefined }],
  ])("should send everything for %s", (_name, change) => {
    expect(load({ ...stored, ...change })).toBeNull();
  });

  it("should send everything when the file is missing or broken", () => {
    expect(loadLedger("/missing/sent.json", target, now)).toBeNull();
    expect(load("{broken")).toBeNull();
  });
});

describe("changedRows", () => {
  const rows = [
    row("2026-09-01", "opus", 5),
    row("2026-09-02", "opus", 7),
    row("2026-09-02", "sonnet", 1),
  ];

  it("should send only new and changed rows", () => {
    const grown = [
      row("2026-09-01", "opus", 6),
      rows[1],
      rows[2],
    ] as UsageRow[];
    expect(changedRows(result(grown, []), stored)).toEqual([
      grown[0],
      grown[2],
    ]);
  });

  it("should send a day's token rows when only its effort changed", () => {
    const known = rows.slice(0, 2);
    const days = [effort("2026-09-01", 2), effort("2026-09-02", 1)];
    expect(changedRows(result(known, days), stored)).toEqual([known[0]]);
  });

  it("should send nothing when nothing changed", () => {
    const days = [effort("2026-09-01", 1), effort("2026-09-02", 1)];
    expect(changedRows(result(rows.slice(0, 2), days), stored)).toEqual([]);
  });
});

describe("ingest", () => {
  const first = result(
    [row("2026-09-01", "opus", 5), row("2026-09-02", "opus", 7)],
    [effort("2026-09-01", 1), effort("2026-09-02", 1)],
  );

  /** A signed-in context whose server answers each POST with `statuses` in turn. */
  async function signedIn(...statuses: number[]) {
    const server = await fakeServer(({ path }) => {
      if (path !== "/api/usage/ingest") return { status: 404 };
      const status = statuses.shift() ?? 200;
      return { status, body: status === 200 ? '{"ok":true}' : "boom" };
    });
    const context = fakeContext(server.origin);
    await signIn(context);
    return {
      server,
      context,
      output: () => context.output.join("\n"),
      bodies: () => server.requests.map(({ body }) => JSON.parse(body)),
      ledger: () =>
        JSON.parse(
          readFileSync(ledgerPath(context.origin, context.env), "utf8"),
        ),
    };
  }

  it("should post everything first and record it", async () => {
    const { server, context, output, ledger, bodies } = await signedIn();
    await ingest(context, first);
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      method: "POST",
      headers: {
        authorization: "Bearer access",
        "content-type": "application/json",
      },
    });
    expect(bodies()).toEqual([
      { device: "device", rows: first.rows, effortRows: first.effortRows },
    ]);
    expect(ledger()).toMatchObject({
      version: 1,
      device: "device",
      endpoint: context.endpoint,
    });
    expect(ledger().fullSyncAt).toBeGreaterThan(0);
    expect(output()).toContain(
      `Upserting 2 rows (full) → ${context.endpoint}\nResponse: 200 in `,
    );
    expect(output()).toContain(
      "\nDone.\n  rows:    2\n  days:    2\n  range:   2026-09-01 → 2026-09-02\n  tokens:  12\n",
    );
  });

  it("should make no request when nothing changed", async () => {
    const { server, context } = await signedIn();
    await ingest(context, first);
    await ingest(context, first);
    expect(server.requests).toHaveLength(1);
    expect(context.output.at(-1)).toBe("No changes since the last ingest.");
  });

  it("should send only what grew, and everything with full", async () => {
    const { context, bodies } = await signedIn();
    await ingest(context, first);
    const grown = result(
      [row("2026-09-01", "opus", 5), row("2026-09-02", "opus", 9)],
      first.effortRows,
    );
    await ingest(context, grown);
    await ingest(context, grown, { full: true });
    expect(bodies().map((body) => body.rows.length)).toEqual([2, 1, 2]);
    expect(bodies()[1]).toEqual({
      device: "device",
      rows: [grown.rows[1]],
      effortRows: [effort("2026-09-02", 1)],
    });
  });

  it("should drop pruned rows only on a full send", async () => {
    const { context, ledger } = await signedIn();
    await ingest(context, first);
    const pruned = result([row("2026-09-02", "opus", 8)], []);
    await ingest(context, pruned);
    expect(Object.keys(ledger().rows)).toHaveLength(2);
    await ingest(context, pruned, { full: true });
    expect(Object.keys(ledger().rows)).toHaveLength(1);
  });

  it("should record only the batches sent before a failure", async () => {
    const { context, output, ledger, bodies } = await signedIn(200, 500);
    await expect(ingest(context, first, { batchRows: 1 })).rejects.toThrow(
      "ingest endpoint 500: boom",
    );
    expect(Object.keys(ledger().rows)).toEqual([
      "2026-09-01|claude|anthropic|opus|s",
    ]);
    expect(output()).not.toContain("Done.");
    // The full send never finished, so the next run starts it again.
    expect(ledger().fullSyncAt).toBe(0);
    await ingest(context, first);
    expect(bodies().at(-1).rows).toHaveLength(2);
  });

  it("should keep the ledger when a later send fails", async () => {
    const { context, ledger, bodies } = await signedIn(200, 500);
    await ingest(context, first);
    const before = ledger();
    const grown = result([row("2026-09-02", "opus", 9)], []);
    await expect(ingest(context, grown)).rejects.toThrow("500");
    expect(ledger()).toEqual(before);
    await ingest(context, grown);
    expect(bodies().at(-1).rows).toEqual(grown.rows);
  });

  it.each([
    [{ status: 200, body: "<html>Sign in</html>" }, "not the expected reply"],
    [{ status: 200, body: '{"ok":false}' }, "not the expected reply"],
    [{ status: 302, headers: { location: "/login" } }, "ingest endpoint 302"],
  ])("should not record rows the server did not take: %j", async (reply, why) => {
    const server = await fakeServer(({ path }) =>
      path === "/login" ? { status: 200, body: '{"ok":true}' } : reply,
    );
    const context = fakeContext(server.origin);
    await signIn(context);
    await expect(ingest(context, first)).rejects.toThrow(why);
    expect(existsSync(ledgerPath(context.origin, context.env))).toBe(false);
    expect(server.requests).toHaveLength(1);
  });

  it("should repeat a day's effort in each batch with its rows", async () => {
    const { context, bodies } = await signedIn();
    const day = result(
      [row("2026-09-01", "opus", 5), row("2026-09-01", "sonnet", 7)],
      [effort("2026-09-01", 1)],
    );
    await ingest(context, day, { batchRows: 1 });
    expect(bodies().map((body) => body.effortRows)).toEqual([
      day.effortRows,
      day.effortRows,
    ]);
  });

  it("should fail before any request when signed out", async () => {
    const server = await fakeServer(() => ({ status: 200 }));
    await expect(ingest(fakeContext(server.origin), first)).rejects.toThrow(
      "not signed in — run: agent-usage auth login",
    );
    expect(server.requests).toEqual([]);
  });

  it("should only print on a dry run", async () => {
    const { server, context } = await signedIn();
    await ingest(context, first, { dryRun: true });
    context.env.AGENT_USAGE_DRY_RUN = "1";
    await ingest(context, first);
    expect(server.requests).toEqual([]);
    expect(existsSync(ledgerPath(context.origin, context.env))).toBe(false);
    const line = `Dry run: 2 rows (full) → ${context.endpoint}`;
    expect(context.output.filter((printed) => printed === line)).toHaveLength(
      2,
    );
    expect(JSON.parse(context.output.at(-1) ?? "")).toEqual({
      device: "device",
      rows: first.rows,
      effortRows: first.effortRows,
    });
  });

  it("should say so when there are no rows", async () => {
    const context = fakeContext("http://127.0.0.1:1");
    await ingest(context, result([], []));
    expect(context.output).toEqual(["Nothing to ingest."]);
  });
});

it("should format counts and durations for the log", () => {
  expect([0, 999, 1000, 1234567].map(formatCount)).toEqual([
    "0",
    "999",
    "1,000",
    "1,234,567",
  ]);
  expect([845, 2221, 3000, 2500, 62_003].map(formatDuration)).toEqual([
    "845ms",
    "2.221s",
    "3s",
    "2.5s",
    "1m2.003s",
  ]);
});
