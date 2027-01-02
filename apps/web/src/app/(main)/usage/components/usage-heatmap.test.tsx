import { intensityOf } from "@workspace/usage/heatmap-intensity";
import type { DayContribution } from "@workspace/usage/types";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { UsageHeatmap } from "./usage-heatmap";

const BILLION = 1_000_000_000;

function day(date: string, tokens: number): DayContribution {
  return {
    date,
    totals: { tokens, cost: 1, messages: 1 },
    intensity: intensityOf(tokens),
    tokenBreakdown: {
      input: tokens,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
    },
    agents: [],
    models: [],
  };
}

const contributions = [
  day("2024-12-30", 5_000_000),
  day("2025-03-03", 200_000_000), // Monday
  day("2025-03-04", 0), // idle
  day("2025-03-05", BILLION),
  day("2025-03-12", 3 * BILLION), // a week later: the busiest
];
const bestDay = { date: "2025-03-12", cost: 1, tokens: 3 * BILLION };

const renderHeatmap = (searchParams = "?year=2025", days = contributions) =>
  render(
    <UsageHeatmap
      bestDay={bestDay}
      contributions={days}
      highUsageDays={[]}
      modelDisplayNames={{}}
    />,
    { wrapper: withNuqsTestingAdapter({ searchParams }) },
  );

describe("UsageHeatmap", () => {
  it("should name the busiest day and explain every step", async () => {
    const screen = await renderHeatmap();

    await expect
      .element(
        screen.getByRole("button", {
          name: /^12 Mar 2025, busiest day: 3B tokens/,
        }),
      )
      .toBeInTheDocument();
    const legend = screen.getByRole("list");
    for (const label of ["None", "<100M", "100M+", "300M+", "1B+"]) {
      await expect.element(legend.getByText(label)).toBeInTheDocument();
    }
    await expect.element(legend.getByText("Busiest day")).toBeInTheDocument();
  });

  it("should give every step its own colour", async () => {
    const screen = await renderHeatmap();
    const swatches = screen
      .getByRole("list")
      .first()
      .element()
      .querySelectorAll("li > span");
    const colours = [...swatches]
      .slice(0, 5)
      .map((swatch) => getComputedStyle(swatch).backgroundColor);

    // The classes come from another package, so a missed Tailwind source
    // leaves the cells transparent.
    expect(colours).not.toContain("rgba(0, 0, 0, 0)");
    expect(new Set(colours).size).toBe(5);
  });

  it("should outline the busiest day and no others", async () => {
    const screen = await renderHeatmap();
    const outlined = screen
      .getByRole("group", { name: /Active days in 2025/ })
      .getByRole("button")
      .elements()
      .filter((day) => getComputedStyle(day).boxShadow !== "none")
      .map((day) => (day as HTMLElement).dataset.date);

    expect(outlined).toEqual(["2025-03-12"]);
  });

  it("should leave the busiest day out of other years", async () => {
    const screen = await renderHeatmap("?year=2024");

    await expect
      .element(screen.getByRole("button", { name: /^30 Dec 2024: 5M/ }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("Busiest day"))
      .not.toBeInTheDocument();
  });

  it("should be one tab stop that arrow keys move, skipping idle days", async () => {
    const screen = await renderHeatmap();
    const grid = screen.getByRole("group", { name: /Active days in 2025/ });
    const button = (name: RegExp) => grid.getByRole("button", { name });
    const tabStops = () =>
      grid.element().querySelectorAll('[tabindex="0"]').length;

    // Idle days are not buttons at all.
    expect(grid.getByRole("button").elements()).toHaveLength(3);
    expect(tabStops()).toBe(1);

    (button(/^12 Mar 2025/).element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(button(/^5 Mar 2025/)).toHaveFocus();

    // Up from Wednesday passes idle Tuesday and lands on Monday.
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(button(/^3 Mar 2025/)).toHaveFocus();
    expect(tabStops()).toBe(1);

    // Browser shortcuts such as Alt+Left (Back) are left alone.
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await expect.element(button(/^3 Mar 2025/)).toHaveFocus();

    // Nothing further that way, so focus stays put.
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(button(/^3 Mar 2025/)).toHaveFocus();
  });

  it("should fit a whole year on a portrait tablet", async () => {
    await page.viewport(744, 1133);
    const screen = await renderHeatmap();
    const scroller = screen.container.querySelector<HTMLElement>(
      "[data-slot=scroll-shadow]",
    );
    // An iPad mini is 744px wide, where the page container leaves 608px.
    (scroller as HTMLElement).style.width = "608px";

    expect(scroller?.scrollWidth).toBe(608);
  });

  it("should open on the last active day and fade the cut-off edges", async () => {
    await page.viewport(390, 844);
    // Far enough into the year to start off screen, with empty weeks after it.
    const screen = await renderHeatmap("?year=2025", [
      ...contributions,
      day("2025-09-10", 5_000_000),
    ]);
    const scroller = screen.container.querySelector(
      "[data-slot=scroll-shadow]",
    ) as HTMLElement;
    const lastActive = screen.getByRole("button", { name: /^10 Sep 2025/ });

    await expect
      .element(scroller)
      .toHaveAttribute("data-left-right-scroll", "true");
    expect(scroller.scrollLeft).toBeGreaterThan(0);
    const view = scroller.getBoundingClientRect();
    const cell = lastActive.element().getBoundingClientRect();
    expect(cell.left).toBeGreaterThanOrEqual(view.left);
    expect(cell.right).toBeLessThanOrEqual(view.right);
  });

  it("should offer details only for days that can be selected", async () => {
    const screen = await renderHeatmap();
    const svg = screen.container.querySelector("svg[role=presentation]");
    const { left, top, width, height } = (
      svg as Element
    ).getBoundingClientRect();
    // 12 Mar 2025 is a Wednesday in the year's eleventh week column.
    const slot = 10 * 7 + 3;
    const slots = Number(svg?.getAttribute("viewBox")?.split(" ")[2]);

    svg?.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        clientX: left + ((slot + 0.5) / slots) * width,
        clientY: top + height / 2,
      }),
    );
    await expect.element(screen.getByText(/3B tokens · /)).toBeInTheDocument();
    await expect
      .element(screen.getByText(/select for details/))
      .not.toBeInTheDocument();

    (
      screen
        .getByRole("button", { name: /^12 Mar 2025/ })
        .element() as HTMLElement
    ).focus();
    await expect
      .element(screen.getByText(/select for details/))
      .toBeInTheDocument();
  });

  it("should put a day at exactly 1B on the line, in the top colour", async () => {
    const screen = await renderHeatmap();
    const svg = screen.container.querySelector("svg[role=presentation]");
    const paths = [...(svg?.querySelectorAll("path") ?? [])];
    const [low, high] = paths.map((path) => path.getAttribute("d") ?? "");
    const line = svg?.parentElement?.querySelector<HTMLElement>("div");
    const topSwatch = screen
      .getByRole("list")
      .first()
      .element()
      .querySelector("li:nth-child(5) > span");

    expect(Number.parseFloat(line?.style.top ?? "")).toBeCloseTo(66.67, 1);
    expect(getComputedStyle(paths[1]).fill).toBe(
      getComputedStyle(topSwatch as Element).backgroundColor,
    );

    // Scaled to the 3B peak: 1B is a third of the height, 3B all of it.
    expect(high.match(/V[\d.]+(?=h)/g)).toEqual(["V66.67", "V0.00"]);
    expect(low.match(/V[\d.]+(?=h)/g)).toEqual(["V93.33"]);
  });
});
