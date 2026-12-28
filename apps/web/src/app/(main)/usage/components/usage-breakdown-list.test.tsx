import type { UsageBreakdownRow } from "@workspace/usage/types";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { UsageBreakdownList } from "./usage-breakdown-list";

const row: UsageBreakdownRow = {
  key: "opus",
  provider: "anthropic",
  providers: ["anthropic"],
  tokens: 2_000_000,
  cost: 30,
  costPerMillionTokens: 15,
  messages: 1200,
  sparkline: [],
  firstUsed: "2026-01-01",
  lastUsed: "2026-01-02",
  activeDays: 2,
  agents: ["claude"],
  tokenBreakdown: {
    input: 2_000_000,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
  },
};

const names = {
  providerDisplayNames: { anthropic: "Anthropic" },
  modelDisplayNames: { opus: "Claude Opus" },
};

describe("UsageBreakdownList", () => {
  it("should render each row's name, provider and figures", async () => {
    const screen = await render(
      <UsageBreakdownList
        names={names}
        onOpenProfile={vi.fn()}
        rows={[row]}
        viewId="model"
      />,
    );

    await expect.element(screen.getByText("Claude Opus")).toBeInTheDocument();
    await expect.element(screen.getByText("Anthropic")).toBeInTheDocument();
    await expect.element(screen.getByText("2M")).toBeInTheDocument();
    await expect.element(screen.getByText("US$30.00")).toBeInTheDocument();
    await expect
      .element(screen.getByText(/1,200 messages/))
      .toBeInTheDocument();
  });

  it("should open a model's profile, but offer none for other rows", async () => {
    const onOpenProfile = vi.fn();
    const screen = await render(
      <UsageBreakdownList
        names={names}
        onOpenProfile={onOpenProfile}
        rows={[row]}
        viewId="model"
      />,
    );

    await screen
      .getByRole("button", { name: "View profile for Claude Opus" })
      .click();
    expect(onOpenProfile).toHaveBeenCalledWith("opus");

    await screen.rerender(
      <UsageBreakdownList
        names={names}
        onOpenProfile={onOpenProfile}
        rows={[row]}
        viewId="agent"
      />,
    );
    await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
    // The logo is the agent's maker, so the providers it used are spelt out.
    await expect.element(screen.getByText("Anthropic")).toBeVisible();
    await expect
      .element(screen.getByText("Anthropic"))
      .not.toHaveClass("sr-only");
  });

  it("should name agents, and fall back to the key", async () => {
    const screen = await render(
      <UsageBreakdownList
        names={names}
        onOpenProfile={vi.fn()}
        rows={[{ ...row, key: "claude" }, row]}
        viewId="agent"
      />,
    );

    await expect.element(screen.getByText("Claude Code")).toBeInTheDocument();
    await expect.element(screen.getByText("opus")).toBeInTheDocument();
  });

  it("should cap a long list until Show all", async () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      ...row,
      key: `m${index + 1}`,
    }));
    const screen = await render(
      <UsageBreakdownList
        names={names}
        onOpenProfile={vi.fn()}
        rows={rows}
        viewId="model"
      />,
    );

    const last = screen.getByText("m12", { exact: true });
    await expect
      .element(screen.getByText("m10", { exact: true }))
      .toBeInTheDocument();
    await expect.element(last).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Show all 12 rows" }).click();

    await expect.element(last).toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Show fewer rows" }))
      .toHaveAttribute("aria-expanded", "true");
  });

  it("should render the empty state", async () => {
    const screen = await render(
      <UsageBreakdownList
        names={names}
        onOpenProfile={vi.fn()}
        rows={[]}
        viewId="model"
      />,
    );

    await expect
      .element(screen.getByText("No results match your filters."))
      .toBeInTheDocument();
  });
});
