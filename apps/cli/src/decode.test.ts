import { describe, expect, it } from "vitest";
import {
  count,
  decode,
  Malformed,
  normaliseEffort,
  optionalObject,
  parseTimestamp,
  text,
} from "./decode.ts";

describe("parseTimestamp", () => {
  const utc = Date.UTC(2026, 8, 12, 15, 30);

  it.each([
    ["2026-09-12T15:30:00Z", utc],
    ["2026-09-12T15:30:00.123456789Z", utc + 123],
    ["2026-09-12T23:30:00+08:00", utc],
    ["2026-09-12t15:30:00z", utc],
    ["2026-09-12 15:30:00Z", utc],
    ["2026-09-12T07:30:00\u221208:00", utc],
    ["2028-02-29T00:00:00Z", Date.UTC(2028, 1, 29)],
    // A leap second counts as the second before it, so its day never moves.
    ["2026-12-31T23:59:60Z", Date.UTC(2026, 11, 31, 23, 59, 59)],
  ])("should read %s", (value, want) => {
    expect(parseTimestamp(value)).toBe(want);
  });

  it.each([
    "",
    "not-a-time",
    "2026-09-12",
    // Date.parse reads these two, as local time and as 2 March.
    "2026-09-12 15:30:00",
    "2026-02-30T00:00:00Z",
    "2026-02-29T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-09-12T25:00:00Z",
    "2026-09-12T15:30:61Z",
    "2026-09-12T15:30:00+24:00",
    // Date.parse reads this as midnight the next day.
    "2026-09-12T24:00:00Z",
  ])("should reject %j", (value) => {
    expect(parseTimestamp(value)).toBeNull();
  });
});

describe("field readers", () => {
  it("should default missing and null fields", () => {
    expect([text(undefined), text(null)]).toEqual(["", ""]);
    expect([count(undefined), count(null)]).toEqual([0, 0]);
    expect([optionalObject(undefined), optionalObject(null)]).toEqual([
      null,
      null,
    ]);
  });

  it("should cut fractions towards zero without producing -0", () => {
    expect([count(12.9), count(-3.7), count(-0.5)]).toEqual([12, -3, 0]);
  });

  it("should reject a wrong type instead of coercing it", () => {
    for (const read of [
      () => text(5),
      () => count("5"),
      () => count(true),
      () => optionalObject([]),
      () => optionalObject("{}"),
    ]) {
      expect(read).toThrow(Malformed);
    }
  });
});

describe("decode", () => {
  it("should return null for invalid JSON, non-objects and malformed fields", () => {
    const read = (value: Record<string, unknown>) => text(value.name);
    expect(decode('{"name":"a"}', read)).toBe("a");
    for (const raw of ["{nope", "[]", "null", "3", '{"name":1}']) {
      expect(decode(raw, read)).toBeNull();
    }
  });

  it("should let unexpected errors through", () => {
    expect(() =>
      decode("{}", () => {
        throw new TypeError("bug");
      }),
    ).toThrow("bug");
  });
});

it("should normalise effort labels", () => {
  expect(normaliseEffort(" HIGH ")).toBe("high");
  expect(normaliseEffort("  ")).toBeNull();
});
