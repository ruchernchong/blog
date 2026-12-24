import type { UsageSummary } from "@workspace/usage/types";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { UsageHero } from "./usage-hero";

const summary: UsageSummary = {
  totalTokens: 90_110_000_000,
  totalCost: 12_400,
  totalDays: 300,
  activeDays: 212,
  averagePerDay: 58.49,
  maxCostInSingleDay: 400,
  agents: ["claude", "codex"],
  providers: ["anthropic", "openai"],
  models: ["claude-opus", "gpt-5.5", "claude-sonnet"],
  currentStreak: 14,
  longestStreak: 30,
  bestDay: { date: "2026-12-24", cost: 2778, tokens: 5_470_000_000 },
  highUsageDays: [
    { date: "2026-12-24", cost: 2778, tokens: 5_470_000_000 },
    { date: "2026-08-02", cost: 890, tokens: 1_700_000_000 },
  ],
  favouriteModel: "claude-opus",
};

const figuresOf = (container: Element) =>
  [...container.querySelectorAll("dl > div")].map((figure) =>
    [...figure.children].map((part) => part.textContent),
  );

describe("UsageHero", () => {
  it("should show each all-time figure with what it is measured against", async () => {
    const screen = await render(
      <UsageHero lastUpdated={<span>Updated today</span>} summary={summary} />,
    );

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "Usage" }))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Updated today")).toBeInTheDocument();
    expect(figuresOf(screen.container)).toEqual([
      ["Tokens", "90.11B", "All time"],
      ["API equivalent", "US$12.4K", "At list prices, not what I paid"],
      ["Busiest day", "5.47B", "Tokens on 24 Dec 2026"],
      ["1B+ token days", "2", "Of 212 active days"],
      ["Models", "3", "Across 2 agents"],
    ]);
  });

  it("should leave out the busiest day when there is no usage", async () => {
    const screen = await render(
      <UsageHero summary={{ ...summary, bestDay: null, highUsageDays: [] }} />,
    );

    expect(figuresOf(screen.container).map(([label]) => label)).toEqual([
      "Tokens",
      "API equivalent",
      "1B+ token days",
      "Models",
    ]);
  });
});
