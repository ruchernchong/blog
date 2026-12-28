import type { UsageBreakdownRow } from "@workspace/usage/types";
import { describe, expect, it } from "vitest";
import {
  buildBreakdownTrend,
  columnPreferenceAfterChange,
  compareRows,
  filterRows,
  providerOptionsFor,
  rowDisplayName,
  rowLogoProviders,
} from "./usage-breakdown-rows";

function row(
  key: string,
  providers: string[],
  tokens: number,
  cost: number | null,
): UsageBreakdownRow {
  return {
    key,
    provider: providers.length === 1 ? providers[0] : null,
    providers,
    tokens,
    cost,
    costPerMillionTokens: cost === null ? null : (cost / tokens) * 1_000_000,
    messages: tokens / 10,
    sparkline: [],
    firstUsed: "2026-01-01",
    lastUsed: "2026-01-02",
    activeDays: 2,
    agents: ["claude"],
    tokenBreakdown: {
      input: tokens,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
    },
  };
}

const names = {
  providerDisplayNames: { anthropic: "Anthropic", openai: "OpenAI" },
  modelDisplayNames: { opus: "Claude Opus" },
};

const rows = [
  row("opus", ["anthropic"], 300, 9),
  row("gpt", ["openai", "opencode"], 200, null),
  row("free", ["anthropic"], 100, 0),
];

describe("rowDisplayName", () => {
  it("should resolve names per view and fall back to the key", () => {
    expect(rowDisplayName(rows[0], "model", names)).toBe("Claude Opus");
    expect(rowDisplayName(row("openai", [], 1, 0), "provider", names)).toBe(
      "OpenAI",
    );
    expect(rowDisplayName(row("claude", [], 1, 0), "agent", names)).toBe(
      "Claude Code",
    );
    expect(rowDisplayName(rows[0], "agent", names)).toBe("opus");
  });
});

describe("rowLogoProviders", () => {
  it("should show an agent's maker, not every provider it used", () => {
    const logos = (agent: string) =>
      rowLogoProviders(row(agent, ["openai", "fireworks-ai"], 1, 0), "agent");

    expect(logos("claude")).toEqual(["anthropic"]);
    expect(logos("opencode")).toEqual(["opencode"]);
  });

  it("should show the provider itself, and each provider of a model", () => {
    expect(rowLogoProviders(row("openai", [], 1, 0), "provider")).toEqual([
      "openai",
    ]);
    expect(rowLogoProviders(rows[1], "model")).toEqual(["openai", "opencode"]);
  });
});

describe("filterRows", () => {
  const none = { search: "", providerFilter: "all", freeOnly: false };

  it("should search display names and provider names", () => {
    expect(
      filterRows(rows, "model", { ...none, search: "claude" }, names).map(
        (r) => r.key,
      ),
    ).toEqual(["opus"]);
    expect(
      filterRows(rows, "model", { ...none, search: "openai" }, names).map(
        (r) => r.key,
      ),
    ).toEqual(["gpt"]);
  });

  it("should filter by provider and to free or unpriced rows", () => {
    expect(
      filterRows(rows, "model", { ...none, providerFilter: "opencode" }, names),
    ).toEqual([rows[1]]);
    expect(
      filterRows(rows, "model", { ...none, freeOnly: true }, names).map(
        (r) => r.key,
      ),
    ).toEqual(["gpt", "free"]);
  });

  it("should keep only open-weight models when that filter is set", () => {
    expect(
      filterRows(
        rows,
        "model",
        { ...none, openWeightModelIds: new Set(["free"]) },
        names,
      ).map((r) => r.key),
    ).toEqual(["free"]);
  });
});

describe("compareRows", () => {
  it("should sort N.A. costs below priced ones when descending", () => {
    const sorted = [...rows].sort((a, b) =>
      compareRows(
        a,
        b,
        { column: "cost", direction: "descending" },
        "model",
        names,
      ),
    );
    expect(sorted.map((r) => r.key)).toEqual(["opus", "free", "gpt"]);
  });

  it("should sort by display name ascending", () => {
    const sorted = [...rows].sort((a, b) =>
      compareRows(
        a,
        b,
        { column: "key", direction: "ascending" },
        "model",
        names,
      ),
    );
    expect(sorted.map((r) => r.key)).toEqual(["opus", "free", "gpt"]);
  });
});

describe("providerOptionsFor", () => {
  it("should list providers by label, and none for the provider view", () => {
    expect(
      providerOptionsFor(rows, "model", names.providerDisplayNames),
    ).toEqual([
      { key: "anthropic", label: "Anthropic" },
      { key: "openai", label: "OpenAI" },
      { key: "opencode", label: "opencode" },
    ]);
    expect(providerOptionsFor(rows, "provider", {})).toEqual([]);
  });
});

describe("buildBreakdownTrend", () => {
  const used = (key: string, sparkline: number[]) => ({
    ...row(key, [], 1, 0),
    sparkline,
  });
  const build = (all: UsageBreakdownRow[], shown = all) =>
    buildBreakdownTrend(shown, { id: "agent", rows: all }, names, "2026-03-01");

  it("should date each day and leave out days and rows without usage", () => {
    const { days, series } = build([
      used("claude", [5, 0, 2]),
      used("codex", [0, 0, 0]),
    ]);

    expect(days).toEqual([
      { date: "2026-02-27", claude: 5 },
      { date: "2026-02-28" },
      { date: "2026-03-01", claude: 2 },
    ]);
    expect(series).toEqual([
      expect.objectContaining({ label: "Claude Code", tokens: 7 }),
    ]);
  });

  it("should keep each row's colour when others are filtered out", () => {
    const all = [used("claude", [1]), used("codex", [1])];
    const [, codex] = build(all).series;

    expect(build(all, [all[1]]).series).toEqual([codex]);
  });

  it("should colour rows by the given order when there is one", () => {
    const all = [used("claude", [1]), used("codex", [1])];
    const { series } = buildBreakdownTrend(
      all,
      { id: "agent", rows: all, seriesOrder: ["codex", "claude"] },
      names,
      "2026-03-01",
    );

    expect(series.map(({ key, color }) => [key, color])).toEqual([
      ["codex", "var(--series-1)"],
      ["claude", "var(--series-2)"],
    ]);
  });

  it("should fold rows past the last colour into Other", () => {
    const all = Array.from({ length: 8 }, (_, index) =>
      used(`agent-${index}`, [1]),
    );
    const { days, series } = build(all);

    expect(series).toHaveLength(7);
    expect(series.at(-1)).toMatchObject({ label: "Other", tokens: 2 });
    expect(days[0][series[6].key]).toBe(2);
    // On its own, a row past the last colour keeps its name.
    expect(build(all, [all[7]]).series).toMatchObject([{ label: "agent-7" }]);
  });
});

describe("columnPreferenceAfterChange", () => {
  it("should not store a locked column the visitor never chose to show", () => {
    expect(
      columnPreferenceAfterChange(
        new Set(["tokens", "cost", "costPerMillionTokens", "messages"]),
        new Set(["tokens", "cost"]),
        "costPerMillionTokens",
      ),
    ).toEqual(new Set(["tokens", "cost", "messages"]));
  });

  it("should keep a locked column the visitor had already shown", () => {
    const next = new Set(["tokens", "costPerMillionTokens"]);

    expect(
      columnPreferenceAfterChange(
        next,
        new Set(["costPerMillionTokens"]),
        "costPerMillionTokens",
      ),
    ).toBe(next);
    expect(columnPreferenceAfterChange("all", new Set(), "cost")).toBe("all");
  });
});
