import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { UsageHighDays } from "./usage-high-days";

describe("UsageHighDays", () => {
  it("should list each day with its tokens, in the order given", async () => {
    const screen = await render(
      <UsageHighDays
        days={[
          { date: "2026-12-24", cost: 2778, tokens: 5_470_000_000 },
          { date: "2026-08-02", cost: 890, tokens: 1_700_000_000 },
        ]}
      />,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Days at 1B+ tokens" }))
      .toBeInTheDocument();
    expect(
      screen
        .getByRole("listitem")
        .elements()
        .map((day) => day.textContent),
    ).toEqual(["24 Dec 20265.47B", "2 Aug 20261.7B"]);
  });

  it("should render nothing before any day reaches 1B", async () => {
    const screen = await render(<UsageHighDays days={[]} />);

    expect(screen.container).toBeEmptyDOMElement();
  });
});
