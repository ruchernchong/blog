import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { helpFor, parseCommand, ROOT, UsageError } from "./commands.ts";
import { completionScript } from "./completions.ts";

const parse = (line: string) => parseCommand(line.split(" ").filter(Boolean));

describe("parseCommand", () => {
  it.each([
    ["measure --json", "measure", { json: true }],
    ["ingest", "ingest", {}],
    ["ingest --dry-run --full", "ingest", { "dry-run": true, full: true }],
    ["ingest --url https://x", "ingest", { url: "https://x" }],
    ["ingest --url=https://x", "ingest", { url: "https://x" }],
    ["run", "run", {}],
    ["auth login", "auth login", {}],
    ["login", "login", {}],
    ["update --check", "update", { check: true }],
    ["uninstall -y", "uninstall", { yes: true }],
    ["-v", "", { version: true }],
    ["-V", "", { version: true }],
    ["--help", "", { help: true }],
    ["auth --help", "auth", { help: true }],
    ["ingest -h", "ingest", { help: true }],
    ["help", "", { help: true }],
    ["help ingest", "ingest", { help: true }],
    ["auth help login", "auth login", { help: true }],
  ])("should read %j", (line, path, values) => {
    const parsed = parse(line);
    expect([parsed.path, { ...parsed.values }]).toEqual([path, values]);
  });

  it("should read the shell to complete for", () => {
    expect(parse("completions zsh").argument).toBe("zsh");
  });

  it.each([
    "",
    "auth",
    "nope",
    "auth nope",
    "measure --full",
    "measure extra",
    "ingest --url",
    "ingest --url=",
    "auth login extra",
    "run --json",
    "completions",
    "completions powershell",
    "completions zsh bash",
    "measure --version",
    "help nope",
  ])("should reject %j", (line) => {
    expect(() => parse(line)).toThrow(UsageError);
  });
});

it("should list visible commands and options in help", () => {
  const help = helpFor(ROOT, "");
  for (const name of ["measure", "ingest", "run", "auth", "update"]) {
    expect(help).toMatch(new RegExp(`^  ${name} `, "m"));
  }
  expect(help).not.toContain("Alias for");
  const { command, path } = parse("ingest -h");
  const ingest = helpFor(command, path);
  expect(ingest).toContain("Usage: agent-usage ingest [OPTIONS]\n");
  expect(ingest).toContain("--url <URL>");
});

describe("completionScript", () => {
  it.each(["bash", "zsh", "fish"])("should be valid %s", (shell) => {
    const script = completionScript(shell);
    expect(script).not.toContain("import");
    // `-n` only checks the syntax. Skipped where the shell is not installed.
    const check = spawnSync(shell, ["-n"], { input: script, encoding: "utf8" });
    if (check.error) return;
    expect([check.status, check.stderr]).toEqual([0, ""]);
  });

  it.each([
    [["au"], "auth"],
    [["auth", "lo"], "login logout"],
    [["ingest", "--f"], "--full"],
    [["ingest", "--full", "--dr"], "--dry-run"],
    [["completions", "z"], "zsh"],
    [["un"], "uninstall"],
    [["ingest", "--url", "https://x", "--f"], "--full"],
    [["ingest", "--url", ""], ""],
  ])("should complete %j in bash", (words, want) => {
    const script = `${completionScript("bash")}
COMP_WORDS=(agent-usage "$@"); COMP_CWORD=$#; _agent_usage; echo "\${COMPREPLY[*]}"`;
    const { stdout } = spawnSync("bash", ["-c", script, "bash", ...words], {
      encoding: "utf8",
    });
    expect(stdout.trim()).toBe(want);
  });
});
