import { OTHER_SERIES_KEY } from "@workspace/usage/weekly-insights";
import { describe, expect, it } from "vitest";
import {
  describeSeries,
  OTHER_SERIES_COLOR,
  SERIES_COLORS,
} from "./usage-series";

describe("describeSeries", () => {
  it("should assign colours in order, label other, and compute shares", () => {
    expect(
      describeSeries(
        [
          {
            key: "opus",
            tokens: [30, 30],
            members: [{ key: "opus-5", tokens: [30, 30] }],
          },
          { key: "sonnet", tokens: [20, 0] },
          { key: OTHER_SERIES_KEY, tokens: [10, 10] },
        ],
        (key) => key.toUpperCase(),
      ),
    ).toEqual([
      {
        key: "opus",
        label: "OPUS",
        color: SERIES_COLORS[0],
        share: 0.6,
        members: [{ key: "opus-5", label: "OPUS-5" }],
      },
      {
        key: "sonnet",
        label: "SONNET",
        color: SERIES_COLORS[1],
        share: 0.2,
        members: [],
      },
      {
        key: OTHER_SERIES_KEY,
        label: "Other",
        color: OTHER_SERIES_COLOR,
        share: 0.2,
        members: [],
      },
    ]);
  });

  it("should share out only the last weeks, without changing colours", () => {
    const described = describeSeries(
      [
        { key: "retired", tokens: [90, 0, 0] },
        { key: "opus", tokens: [0, 30, 30] },
        { key: "sonnet", tokens: [0, 0, 20] },
      ],
      (key) => key,
      2,
    );

    expect(described.map(({ share }) => share)).toEqual([0, 0.75, 0.25]);
    expect(described.map(({ color }) => color)).toEqual(
      SERIES_COLORS.slice(0, 3),
    );
  });

  it("should report zero shares when there are no tokens", () => {
    expect(
      describeSeries([{ key: "a", tokens: [0] }], (key) => key)[0].share,
    ).toBe(0);
  });
});
