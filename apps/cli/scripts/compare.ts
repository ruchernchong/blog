/**
 * Checks that this build reports the same rows as the installed collector on this
 * Mac's real logs. Run it after changing a parser or upgrading Bun: the server
 * never lowers a stored total, so a wrong count is permanent. Nothing is sent:
 * every run is a dry run.
 *
 *   pnpm --filter @workspace/cli compare
 *
 * That compiles first, so it judges the current source. Run this file directly to
 * keep the same build, whose cache then has to stay right as the logs change. It
 * prints one summary line, so repeated runs can be appended to a file. `warnings`
 * counts what either one could not read, and so was not compared. Exits 1
 * on any mismatch.
 */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { effortRowSchema, usageRowSchema } from "@workspace/usage/ingest";
import * as z from "zod";
import { comparePayloads, type Snapshot } from "./compare-payloads.ts";

const installed = join(homedir(), ".local/bin/agent-usage");
const build = join(import.meta.dirname, "../dist/agent-usage");

const snapshotSchema = z.strictObject({
  device: z.string().min(1),
  rows: z.array(usageRowSchema),
  effortRows: z.array(effortRowSchema),
});

function dryRun(label: string, binary: string, args: string[] = []) {
  console.error(`${label}…`);
  const started = performance.now();
  const output = run(binary, ["ingest", "--dry-run", "--full", ...args]);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  // The payload is the last thing printed and the only line starting with "{".
  const snapshot: Snapshot = snapshotSchema.parse(
    JSON.parse(output.stdout.slice(output.stdout.indexOf("\n{") + 1)),
  );
  const warnings = output.stderr.match(/^warning: /gm)?.length ?? 0;
  return { snapshot, seconds, warnings };
}

function run(binary: string, args: string[]) {
  const result = spawnSync(binary, args, {
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${binary} exited with ${result.status}`);
  }
  return result;
}

const version = run(installed, ["--version"]).stdout.trim().split(" ").at(-1);
console.error("Comparing on real logs. This takes a minute or two.");
const before = dryRun("1/4 Installed collector", installed);
// Parsing every log and reading the cache both have to be right.
const parsed = dryRun("2/4 This build, reading every log", build, [
  "--no-cache",
]);
const cached = dryRun("3/4 This build, from its cache", build);
const after = dryRun("4/4 Installed collector again", installed);
const results = [parsed, cached].map(({ snapshot }) =>
  comparePayloads(before.snapshot, snapshot, after.snapshot),
);
const mismatches = results.flatMap((result) => result.mismatches);
for (const mismatch of mismatches) console.error(mismatch);
const runs = [before, parsed, cached, after];
console.log(
  `${new Date().toISOString()} ${mismatches.length === 0 ? "MATCH" : "MISMATCH"}` +
    ` exact=${results.map((result) => result.exact)}` +
    ` growing=${results.map((result) => result.growing)}` +
    ` mismatched=${mismatches.length}` +
    ` warnings=${runs.map((run) => run.warnings)}` +
    ` installed-${version}=${before.seconds}s,${after.seconds}s` +
    ` build=${parsed.seconds}s,${cached.seconds}s`,
);
process.exitCode = mismatches.length === 0 ? 0 : 1;
