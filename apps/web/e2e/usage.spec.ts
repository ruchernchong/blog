import { instant } from "@next/playwright";
import { expect, test } from "@playwright/test";

/**
 * A node inside each section's interactive part, which reads URL state on the
 * client. Each must already be in the prerendered document.
 */
const SECTION_MARKERS = [
  { id: "activity", marker: "More" },
  { id: "period", marker: "Top model" },
  { id: "stack", marker: "Models" },
  { id: "explorer", marker: "rows" },
] as const;

test.describe("/usage initial load", () => {
  test("should commit the page shell under instant()", async ({
    page,
    baseURL,
  }) => {
    await instant(
      page,
      async () => {
        await page.goto("/usage");
        await expect(
          page.getByRole("heading", { level: 1, name: "Usage" }),
        ).toBeVisible();
        for (const { id } of SECTION_MARKERS) {
          await expect(page.locator(`section#${id}`)).toBeVisible();
        }
      },
      { baseURL },
    );
  });

  test.describe("before JavaScript runs", () => {
    test.use({ javaScriptEnabled: false });

    for (const { id, marker } of SECTION_MARKERS) {
      test(`should prerender the ${id} section`, async ({ page }) => {
        await page.goto("/usage");
        await expect(
          page.locator(`section#${id}`).getByText(marker).first(),
        ).toBeVisible();
      });
    }
  });
});
