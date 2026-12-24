import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { UsageCacheSummary } from "./usage-cache-summary";

const tokenMix = {
  input: 100,
  output: 50,
  cacheRead: 300,
  cacheWrite: 100,
  reasoning: 0,
};

describe("UsageCacheSummary", () => {
  it("should show the all-time savings and hit rate", async () => {
    const screen = await render(
      <UsageCacheSummary cacheSavings={1500} tokenMix={tokenMix} />,
    );

    await expect.element(screen.getByText("60%")).toBeInTheDocument();
    await expect.element(screen.getByText("US$1.5K")).toBeInTheDocument();
  });

  it("should fall back when nothing is cached or priced", async () => {
    const screen = await render(
      <UsageCacheSummary
        cacheSavings={null}
        tokenMix={{ ...tokenMix, input: 0, cacheRead: 0, cacheWrite: 0 }}
      />,
    );

    await expect.element(screen.getByText("–")).toBeInTheDocument();
    await expect.element(screen.getByText("N.A.")).toBeInTheDocument();
  });
});
