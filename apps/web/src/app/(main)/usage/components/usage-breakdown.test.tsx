import type { UsageBreakdownRow } from "@workspace/usage/types";
import {
  type OnUrlUpdateFunction,
  withNuqsTestingAdapter,
} from "nuqs/adapters/testing";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { UsageBreakdown, UsageBreakdownFallback } from "./usage-breakdown";

function row(
  key: string,
  overrides: Partial<UsageBreakdownRow> = {},
): UsageBreakdownRow {
  return {
    key,
    provider: "openai",
    providers: ["openai"],
    tokens: 100,
    cost: 1,
    costPerMillionTokens: 1,
    messages: 1,
    sparkline: [],
    firstUsed: "2026-01-01",
    lastUsed: "2026-01-02",
    activeDays: 2,
    agents: ["codex"],
    tokenBreakdown: {
      input: 100,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
    },
    ...overrides,
  };
}

const rows = [
  row("gpt", {
    provider: null,
    providers: ["openai", "opencode"],
    tokens: 300,
    cost: 5,
    providerRows: [
      row("gpt", { tokens: 200, cost: 4 }),
      row("gpt", { provider: "opencode", providers: ["opencode"] }),
    ],
  }),
  row("busy", { tokens: 900, cost: null }),
  row("dear", { tokens: 10, cost: 50 }),
];

const sparkline = Array.from({ length: 90 }, () => 1_000_000);

const renderExplorer = (searchParams = "", onUrlUpdate?: OnUrlUpdateFunction) =>
  render(
    // The page's layout: the Explorer beside a taller section.
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1px" }}>
      <UsageBreakdown
        className="xl:h-full"
        modelDisplayNames={{ gpt: "GPT", busy: "Busy", dear: "Dear" }}
        openWeightModelIds={[]}
        providerDisplayNames={{ openai: "OpenAI", opencode: "OpenCode" }}
        title="Explorer"
        trendEnd="2026-12-28"
        views={[
          { id: "model", label: "Model", description: "", rows },
          {
            id: "agent",
            label: "Agent",
            description: "",
            rows: [row("claude", { sparkline }), row("codex", { sparkline })],
          },
        ]}
      />
      <div data-testid="beside" style={{ height: 1200 }} />
    </div>,
    {
      wrapper: withNuqsTestingAdapter({
        hasMemory: true,
        onUrlUpdate,
        searchParams,
      }),
    },
  );

const drawnBars = () =>
  document.querySelectorAll(".recharts-bar-rectangle path");

const textOf = (elements: Element[]) =>
  elements.map((element) => element.textContent?.trim() ?? "");

describe("UsageBreakdown", () => {
  // The grid replaces the two-line rows from `lg`.
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it("should leave aria-sort out of the server HTML", async () => {
    // Android never sets it, so sending it would fail to hydrate there.
    const html = renderToString(
      <UsageBreakdownFallback
        modelDisplayNames={{}}
        openWeightModelIds={[]}
        providerDisplayNames={{}}
        title="Explorer"
        trendEnd="2026-12-28"
        views={[{ id: "model", label: "Model", description: "", rows }]}
      />,
    );
    expect(html).toContain('role="columnheader"');
    expect(html).not.toContain("aria-sort");

    const screen = await renderExplorer();
    await expect
      .element(screen.getByRole("columnheader", { name: /^Tokens/ }))
      .toHaveAttribute("aria-sort", "descending");
  });

  it("should open a model's profile through the URL", async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const screen = await renderExplorer("", onUrlUpdate);

    await screen.getByRole("button", { name: "View profile for Dear" }).click();

    await expect
      .poll(() => onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get("model"))
      .toBe("dear");
  });

  it("should leave out Provider and Messages until they are needed", async () => {
    const screen = await renderExplorer();
    const headers = screen.getByRole("columnheader");
    await expect.element(headers.first()).toBeInTheDocument();
    const shown = textOf(headers.elements()).join("|");

    expect(shown).toContain("Tokens");
    expect(shown).not.toContain("Provider");
    expect(shown).not.toContain("Messages");

    // A link that sorts by a hidden column still shows it.
    const sorted = await renderExplorer("?sort=messages");
    await expect
      .element(sorted.getByRole("columnheader", { name: /Messages/ }).first())
      .toBeInTheDocument();
  });

  it("should put the highest first when a figure is first sorted", async () => {
    const screen = await renderExplorer();
    const names = () =>
      textOf(screen.getByRole("rowheader").elements()).map(
        (name) => name.match(/GPT|Busy|Dear/)?.[0],
      );
    await expect.poll(names).toEqual(["Busy", "GPT", "Dear"]);

    await screen.getByRole("columnheader", { name: /API Equivalent/ }).click();

    // Unpriced models have no place in a cost ranking, so they go last.
    await expect.poll(names).toEqual(["Dear", "GPT", "Busy"]);
  });

  it("should chart the shown rows' last 90 days outside the model view", async () => {
    const screen = await renderExplorer();
    const legend = screen.getByRole("list", {
      name: "Tokens in the last 90 days",
    });
    await expect.element(legend).not.toBeInTheDocument();

    await screen.getByRole("radio", { name: "Agent" }).click();
    await expect.element(legend).toHaveTextContent("Claude Code90MCodex90M");
    await expect.poll(() => drawnBars().length).toBe(180);

    await screen.getByRole("searchbox").fill("codex");
    await expect.element(legend).not.toHaveTextContent("Claude Code");
    await expect.element(legend).toHaveTextContent("Codex90M");
    await expect.poll(() => drawnBars().length).toBe(90);

    // Nothing matched is not the same as nothing used.
    await screen.getByRole("searchbox").fill("nothing");
    await expect.element(legend).not.toBeInTheDocument();
  });

  it("should fill the height beside it with the chart from xl only", async () => {
    const screen = await renderExplorer("?view=agent");
    await expect.poll(() => drawnBars().length).toBe(180);
    const figure = screen.getByRole("figure", { name: "Tokens per day" });
    const { bottom, height } = figure.element().getBoundingClientRect();
    const beside = screen.getByTestId("beside").element();

    // Taller than its minimum, and level but for the card's own padding.
    expect(height).toBeGreaterThan(400);
    const gap = beside.getBoundingClientRect().bottom - bottom;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(40);
    const plot = figure.element().querySelector(".recharts-surface");
    expect(plot?.getBoundingClientRect().height).toBeCloseTo(height, 0);

    await page.viewport(1279, 900);
    await expect.poll(() => drawnBars().length).toBe(0);
    await expect.element(figure).not.toBeInTheDocument();
  });

  it("should name each provider when a model is expanded", async () => {
    const screen = await renderExplorer("?q=gpt");
    const rowHeaders = screen.getByRole("rowheader");
    await expect.element(rowHeaders.first()).toBeInTheDocument();

    await rowHeaders.first().getByRole("button").click();

    await expect.poll(() => rowHeaders.elements().length).toBe(3);
    const [, ...splits] = textOf(rowHeaders.elements());
    expect(splits).toEqual(["OpenAI", "OpenCode"]);
    // Only the model itself has a profile.
    expect(
      screen.getByRole("button", { name: /View profile/ }).elements(),
    ).toHaveLength(1);
  });
});
