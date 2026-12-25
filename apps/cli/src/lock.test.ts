import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import { withLock } from "./lock.ts";
import { tempHome } from "./test-home.ts";

// O_EXLOCK is Darwin's, and so is the collector.
it.runIf(process.platform === "darwin")(
  "should wait for another process, and say so",
  async () => {
    const { context, printed } = locking();
    const entered = join(context.env.HOME, "entered");
    const release = join(context.env.HOME, "release");
    // Takes the lock, says so with one file, and holds it until the other.
    const script = `
      import { existsSync, writeFileSync } from "node:fs";
      import { setTimeout as sleep } from "node:timers/promises";
      import { withLock } from ${JSON.stringify(join(import.meta.dirname, "lock.ts"))};
      await withLock({ env: ${JSON.stringify(context.env)}, print() {} }, "x.lock", async () => {
        writeFileSync(${JSON.stringify(entered)}, "");
        while (!existsSync(${JSON.stringify(release)})) await sleep(20);
        await sleep(300);
      });
    `;
    const child = spawn(
      process.execPath,
      process.versions.bun
        ? ["-e", script]
        : ["--input-type=module", "-e", script],
      { stdio: "ignore" },
    );
    while (!existsSync(entered)) await sleep(20);
    writeFileSync(release, "");
    const started = performance.now();
    await withLock(context, "x.lock", async () => {});
    expect(performance.now() - started).toBeGreaterThan(200);
    expect(printed).toEqual([expect.stringContaining("Waiting for another")]);
    child.kill();
  },
);

it("should release the lock when the work fails", async () => {
  const { context, printed } = locking();
  await expect(
    withLock(context, "x.lock", async () => {
      throw new Error("failed");
    }),
  ).rejects.toThrow("failed");
  expect(await withLock(context, "x.lock", async () => "again")).toBe("again");
  expect(printed).toEqual([]);
});

function locking() {
  const printed: string[] = [];
  const context = {
    env: { HOME: tempHome() },
    print: (line: string) => {
      printed.push(line);
    },
  };
  return { context, printed };
}
