import { describe, expect, it } from "vitest";
import {
  INTENSITY_CLASSES,
  INTENSITY_LABELS,
  intensityOf,
} from "./heatmap-intensity";
import { HIGH_USAGE_TOKENS } from "./types";

describe("intensityOf", () => {
  it("should step up exactly at each floor", () => {
    expect(
      [
        0,
        1,
        99_999_999,
        100_000_000,
        300_000_000,
        HIGH_USAGE_TOKENS - 1,
        HIGH_USAGE_TOKENS,
        5 * HIGH_USAGE_TOKENS,
      ].map(intensityOf),
    ).toEqual([0, 1, 1, 2, 3, 3, 4, 4]);
  });

  it("should label every level with its floor", () => {
    expect(INTENSITY_LABELS).toEqual([
      "None",
      "<100M",
      "100M+",
      "300M+",
      "1B+",
    ]);
    expect(INTENSITY_LABELS).toHaveLength(INTENSITY_CLASSES.length);
  });
});
