import { describe, expect, it } from "vitest";
import { formatShare } from "./format";

describe("formatShare", () => {
  it("should separate a tiny share from an unused one", () => {
    expect([0, 0.004, 0.005, 0.155, 1].map(formatShare)).toEqual([
      "0%",
      "<1%",
      "1%",
      "16%",
      "100%",
    ]);
  });
});
