import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { eachMatchingLine, listFiles } from "./files.ts";
import { tempHome, writeLog } from "./test-home.ts";

const isJsonl = (name: string) => name.endsWith(".jsonl");

describe("listFiles", () => {
  it("should sort by name within each folder and skip symlinks", () => {
    const home = tempHome();
    // Sorting whole paths would put "a-b/x" before "a/x" but after "a.jsonl".
    for (const path of ["a/x.jsonl", "a-b/x.jsonl", "a.jsonl", "a/skip.txt"]) {
      writeLog(home, path, ["{}"]);
    }
    symlinkSync(join(home, "a.jsonl"), join(home, "link.jsonl"));
    symlinkSync(join(home, "a"), join(home, "linked-folder"));
    expect(
      listFiles(home, isJsonl).map(({ path }) => path.slice(home.length + 1)),
    ).toEqual(["a/x.jsonl", "a-b/x.jsonl", "a.jsonl"]);
  });

  it("should sort names by their bytes, not their UTF-16 code units", () => {
    const home = tempHome();
    for (const name of ["😀.jsonl", "！.jsonl"]) writeLog(home, name, ["{}"]);
    expect(
      listFiles(home, isJsonl).map(({ path }) => path.slice(home.length + 1)),
    ).toEqual(["！.jsonl", "😀.jsonl"]);
  });

  it("should return nothing for a missing folder", () => {
    expect(listFiles(join(tempHome(), "missing"), isJsonl)).toEqual([]);
  });

  it("should change the stamp when a file grows", () => {
    const home = tempHome();
    const path = writeLog(home, "a.jsonl", ["{}"]);
    const [before] = listFiles(home, isJsonl);
    writeFileSync(path, "{}\n{}");
    const [after] = listFiles(home, isJsonl);
    expect(after?.stamp).not.toBe(before?.stamp);
  });
});

describe("eachMatchingLine", () => {
  const matching = (path: string, needles: string[]) => {
    const lines: string[] = [];
    eachMatchingLine(
      path,
      needles.map((needle) => Buffer.from(needle)),
      (line) => lines.push(line),
    );
    return lines;
  };

  it("should return matching lines in order, each once", () => {
    const path = writeLog(tempHome(), "a", [
      "one x y x",
      "",
      "two",
      "three y",
      "four x",
    ]);
    expect(matching(path, ["x", "y"])).toEqual([
      "one x y x",
      "three y",
      "four x",
    ]);
  });

  it("should handle lines that cross and exceed the read buffer", () => {
    const home = tempHome();
    mkdirSync(home, { recursive: true });
    // The buffer starts at 1 MiB; "é" also splits across a read boundary.
    const lines = [0, 1, 700_000, 3_000_000, 5, 1_048_570].map(
      (size, i) => `${"é".repeat(size)}|usage ${i}`,
    );
    const path = writeLog(
      home,
      "big",
      lines.flatMap((l) => [l, "noise"]),
    );
    expect(matching(path, ["usage"])).toEqual(lines);
  });

  it("should return nothing for an empty file", () => {
    expect(matching(writeLog(tempHome(), "a", []), ["x"])).toEqual([]);
  });
});
