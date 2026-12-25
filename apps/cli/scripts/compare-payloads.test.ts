import type { EffortRow, UsageRow } from "@workspace/usage/ingest";
import { expect, it } from "vitest";
import { comparePayloads } from "./compare-payloads.ts";

const row = (inputTokens: number, session = "s"): UsageRow => ({
  date: "2026-09-01",
  agent: "claude",
  provider: "anthropic",
  model: "opus",
  session,
  inputTokens,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
  totalTokens: inputTokens,
  costUsd: null,
  messages: 1,
});
const effort = (classifiedSessionCount: number): EffortRow => ({
  date: "2026-09-01",
  agent: "claude",
  levels: [],
  classifiedSessionCount,
  unclassifiedSessionCount: 0,
});
const compare = (before: UsageRow[], build: UsageRow[], after: UsageRow[]) => {
  const wrap = (rows: UsageRow[]) => ({ device: "d", rows, effortRows: [] });
  const { exact, growing, mismatches } = comparePayloads(
    wrap(before),
    wrap(build),
    wrap(after),
  );
  return [exact, growing, mismatches.length];
};

it("should match identical rows", () => {
  expect(compare([row(1)], [row(1)], [row(1)])).toEqual([1, 0, 0]);
});

it("should accept a growing row only between the two installed runs", () => {
  expect(compare([row(1)], [row(2)], [row(3)])).toEqual([0, 1, 0]);
  expect(compare([], [row(2)], [row(3)])).toEqual([0, 1, 0]);
  expect(compare([], [], [row(3)])).toEqual([0, 1, 0]);
  expect(compare([row(1)], [row(4)], [row(3)])).toEqual([0, 0, 1]);
  expect(compare([row(2)], [row(1)], [row(3)])).toEqual([0, 0, 1]);
});

it("should flag another cost in a growing row", () => {
  const priced = { ...row(2), costUsd: "1" };
  expect(compare([row(1)], [priced], [row(3)])).toEqual([0, 0, 1]);
  expect(compare([], [priced], [row(3)])).toEqual([0, 0, 1]);
});

it("should flag any difference in a settled row", () => {
  expect(compare([row(1)], [row(2)], [row(1)])).toEqual([0, 0, 1]);
  expect(compare([row(1)], [], [row(1)])).toEqual([0, 0, 1]);
  expect(compare([], [row(1)], [])).toEqual([0, 0, 1]);
  expect(compare([row(1)], [row(1, "t")], [row(1)])).toEqual([0, 0, 2]);
});

it("should flag duplicate rows and another device", () => {
  expect(compare([row(1)], [row(9), row(1)], [row(1)])).toEqual([1, 0, 1]);
  const snapshot = (device: string) => ({ device, rows: [], effortRows: [] });
  expect(
    comparePayloads(snapshot("a"), snapshot("b"), snapshot("a")).mismatches,
  ).toHaveLength(1);
});

it("should hold a changing effort day to one of the installed runs", () => {
  const judge = (before: number, build: number, after: number) =>
    comparePayloads(
      { device: "d", rows: [], effortRows: [effort(before)] },
      { device: "d", rows: [], effortRows: [effort(build)] },
      { device: "d", rows: [], effortRows: [effort(after)] },
    ).mismatches.length;
  expect([judge(1, 1, 2), judge(1, 2, 2), judge(1, 3, 2)]).toEqual([0, 0, 1]);
});
