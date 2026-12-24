import type { UsageSummary } from "@workspace/usage/types";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { UsageHero } from "./usage-hero";

const summary: UsageSummary = {
  totalTokens: 4_200_000_000,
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

describe("UsageHero", () => {
  it("should render the narrative and headline figures", async () => {
    const screen = await render(
      <UsageHero
        narrative={[
          { text: "4.2B tokens", highlight: true },
          { text: " across 212 active days." },
        ]}
        summary={summary}
      />,
    );

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "Usage" }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("4.2B tokens across 212 active days."))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("4.2B tokens", { exact: true }))
      .toHaveClass("text-accent");
    await expect.element(screen.getByText("US$12.4K")).toBeInTheDocument();
    await expect
      .element(screen.getByText("At list prices, not what I paid"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("3", { exact: true }))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Across 2 agents")).toBeVisible();
  });

  it("should show the busiest day and how many days reached 1B", async () => {
    const screen = await render(
      <UsageHero narrative={null} summary={summary} />,
    );

    await expect.element(screen.getByText("Busiest day")).toBeInTheDocument();
    await expect
      .element(screen.getByText("5.47B", { exact: true }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("Tokens on 24 Dec 2026"))
      .toBeInTheDocument();
    await expect.element(screen.getByText("1B+ token days")).toBeVisible();
    await expect
      .element(screen.getByText("2", { exact: true }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("Of 212 active days"))
      .toBeInTheDocument();
  });

  it("should render the empty state and last-updated slot", async () => {
    const screen = await render(
      <UsageHero
        lastUpdated={<span>Updated today</span>}
        narrative={null}
        summary={{ ...summary, bestDay: null, models: [] }}
      />,
    );

    await expect
      .element(screen.getByText("No usage recorded yet."))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Updated today")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Busiest day"))
      .not.toBeInTheDocument();
  });
});
