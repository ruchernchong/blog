import {
  type OnUrlUpdateFunction,
  withNuqsTestingAdapter,
} from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { UsageDetails } from "./usage-details.client";

const sections = {
  stack: <p>Stack section</p>,
  cost: <p>Cost section</p>,
  cache: <p>Cache section</p>,
  explorer: <p>Explorer section</p>,
};

const renderDetails = (searchParams = "", onUrlUpdate?: OnUrlUpdateFunction) =>
  render(<UsageDetails sections={sections} />, {
    wrapper: withNuqsTestingAdapter({
      hasMemory: true,
      onUrlUpdate,
      searchParams,
    }),
  });

describe("UsageDetails", () => {
  it("should show one section at a time and keep the tab in the URL", async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const screen = await renderDetails("", onUrlUpdate);

    await expect.element(screen.getByText("Stack section")).toBeVisible();
    await expect
      .element(screen.getByText("Cost section"))
      .not.toBeInTheDocument();

    await screen.getByRole("tab", { name: "Cost" }).click();

    await expect.element(screen.getByText("Cost section")).toBeVisible();
    await expect
      .element(screen.getByText("Stack section"))
      .not.toBeInTheDocument();
    await expect
      .poll(() => onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get("tab"))
      .toBe("cost");
  });

  it("should open the tab named in the URL", async () => {
    const screen = await renderDetails("?tab=cache");

    await expect.element(screen.getByText("Cache section")).toBeVisible();
  });

  it.each([
    "?view=provider",
    "?q=opus",
    "?sort=cost",
    "?free=true",
  ])("should open the Explorer for a filtered link without a tab: %s", async (searchParams) => {
    const screen = await renderDetails(searchParams);

    await expect.element(screen.getByText("Explorer section")).toBeVisible();
  });

  it("should let a chosen tab win over Explorer filters", async () => {
    const screen = await renderDetails("?view=provider");

    await screen.getByRole("tab", { name: "Stack" }).click();

    await expect.element(screen.getByText("Stack section")).toBeVisible();
  });
});
