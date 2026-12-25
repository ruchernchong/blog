import { expect, it } from "vitest";
import { parseCommand } from "./commands.ts";
import type { Context } from "./context.ts";
import { type Actions, dispatch } from "./dispatch.ts";

/** Parses a command line and records which action it reaches, and with what. */
async function reach(line: string): Promise<unknown[]> {
  const calls: unknown[] = [];
  const record =
    (name: string, code = 0) =>
    async (_context: Context, options?: unknown) => {
      calls.push(options === undefined ? name : [name, options]);
      return code;
    };
  const actions = {
    measure: record("measure"),
    ingest: record("ingest"),
    run: record("run", 1),
    login: record("login"),
    logout: record("logout"),
    status: record("status"),
    importSignIn: record("importSignIn"),
    update: record("update"),
    uninstall: record("uninstall"),
    completions: record("completions"),
  } as unknown as Actions;
  const code = await dispatch(
    parseCommand(line.split(" ")),
    {} as Context,
    actions,
  );
  return [...calls, code];
}

it.each([
  ["measure", ["measure", { json: false, useCache: true }], 0],
  [
    "measure --json --no-cache",
    ["measure", { json: true, useCache: false }],
    0,
  ],
  ["ingest", ["ingest", { full: false, useCache: true }], 0],
  [
    "ingest --dry-run --full --no-cache",
    ["ingest", { dryRun: true, full: true, useCache: false }],
    0,
  ],
  // The LaunchAgent sees a failed run by its exit code.
  ["run", "run", 1],
  ["auth login", "login", 0],
  ["login", "login", 0],
  ["auth logout", "logout", 0],
  ["logout", "logout", 0],
  ["auth status", "status", 0],
  ["auth import", "importSignIn", 0],
  // These two decide whether anything on the Mac changes.
  ["update --check", ["update", { check: true }], 0],
  ["update", ["update", { check: false }], 0],
  ["uninstall", ["uninstall", { yes: false }], 0],
  ["uninstall --yes", ["uninstall", { yes: true }], 0],
  ["completions fish", ["completions", "fish"], 0],
])("should run %j", async (line, call, code) => {
  expect(await reach(line)).toEqual([call, code]);
});
