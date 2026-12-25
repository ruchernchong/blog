import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { fakeContext, fakeServer } from "./test-context.ts";
import { tempHome, writeLog } from "./test-home.ts";
import {
  createSwap,
  downloadPackage,
  fetchLatest,
  isNewer,
  latestVersion,
  removeLeftovers,
  replaceableExecutable,
  stageBinary,
  type UpdateEffects,
  update,
  verifySha256,
} from "./update.ts";

it("should compare versions by number", () => {
  expect(isNewer("1.10.0", "1.9.9")).toBe(true);
  expect(isNewer("v2.0.0", "1.99.99")).toBe(true);
  for (const [latest, current] of [
    ["1.0.0", "1.0.0"],
    ["1.0.0", "1.0.1"],
    ["1.9.0", "1.10.0"],
    ["1.0", "0.9.0"],
    ["1.0.0-beta", "0.9.0"],
    ["", "1.0.0"],
    ["2.0.0", ""],
  ] as const) {
    expect(isNewer(latest, current)).toBe(false);
  }
});

it("should check the hash of a shasum line", () => {
  const data = Buffer.from("package");
  const hash = createHash("sha256").update(data).digest("hex");
  verifySha256(data, `${hash.toUpperCase()}  agent-usage-macos.tar.gz\n`);
  for (const bad of ["", `${hash.slice(1)}0  x`, "nothing"]) {
    expect(() => verifySha256(data, bad)).toThrow("SHA-256 mismatch");
  }
});

it("should only let a compiled build replace itself", () => {
  const path = writeLog(tempHome(), "agent-usage", ["binary"]);
  expect(() => replaceableExecutable(undefined, path)).toThrow(
    "only a compiled agent-usage can update itself",
  );
  expect(replaceableExecutable("build", path)).toBe(realpathSync(path));
});

it("should swap a binary and back without a gap", () => {
  const home = tempHome();
  const executable = writeLog(home, "agent-usage", ["old"]);
  const staged = writeLog(home, ".staged", ["new"]);
  const old = statSync(executable).ino;
  const swap = createSwap(staged, executable);
  swap.apply();
  expect(readFileSync(executable, "utf8")).toBe("new");
  swap.undo();
  // The very same file, which macOS still trusts, and not a copy.
  expect(statSync(executable).ino).toBe(old);
  expect(readFileSync(staged, "utf8")).toBe("new");
  swap.apply();
  expect(readFileSync(executable, "utf8")).toBe("new");
});

it("should clear copies of interrupted updates, and nothing else", () => {
  const home = tempHome();
  const folder = dirname(writeLog(home, "bin/agent-usage", ["app"]));
  for (const name of [".agent-usage-old", ".agent-usage-old.replaced", "x"]) {
    writeLog(folder, name, [""]);
  }
  // Too new to be sure that no other update is using them.
  removeLeftovers(folder);
  expect(readdirSync(folder)).toHaveLength(4);
  vi.useFakeTimers({ now: Date.now() + 2 * 60 * 60_000, toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  removeLeftovers(folder);
  expect(readdirSync(folder).sort()).toEqual(["agent-usage", "x"]);
});

it("should prepare a whole, runnable copy in the target folder", () => {
  const home = tempHome();
  const source = writeLog(home, "new/agent-usage", ["new"]);
  const folder = dirname(writeLog(home, "bin/agent-usage", ["old"]));
  const staged = stageBinary(source, folder);
  expect(dirname(staged)).toBe(folder);
  expect(readFileSync(staged, "utf8")).toBe("new");
  expect(statSync(staged).mode & 0o777).toBe(0o755);
  expect(() => stageBinary(join(home, "missing"), folder)).toThrow(
    "prepare the new binary",
  );
  expect(readdirSync(folder)).toHaveLength(2);
});

/** Serves a release package the way GitHub does. */
async function releaseServer(version: string, damage = "") {
  const build = tempHome();
  writeLog(build, "agent-usage/bin/agent-usage", ["#!/bin/sh"]);
  writeLog(build, "agent-usage/macos/install.sh", ["exit 0"]);
  spawnSync("tar", ["-czf", "p.tar.gz", "agent-usage"], { cwd: build });
  const archive = readFileSync(join(build, "p.tar.gz"));
  const hash = createHash("sha256").update(archive).digest("hex");
  const asset = `/download/v${version}/agent-usage-macos.tar.gz`;
  const files: Record<string, string | Buffer> = {
    "/latest": JSON.stringify({ tag_name: `v${version}` }),
    [asset]: Buffer.concat([archive, Buffer.from(damage)]),
    [`${asset}.sha256`]: `${hash}  agent-usage-macos.tar.gz\n`,
  };
  const { origin, requests } = await fakeServer(({ path }) => {
    const body = files[path];
    return body === undefined ? { status: 404 } : { status: 200, body };
  });
  const source = {
    latestUrl: `${origin}/latest`,
    downloadBase: `${origin}/download`,
  };
  return { source, requests };
}

describe("downloadPackage", () => {
  it("should extract a package whose checksum matches", async () => {
    const { source } = await releaseServer("1.2.3");
    const folder = tempHome();
    await downloadPackage(source, "1.2.3", folder);
    const binary = join(folder, "agent-usage/bin/agent-usage");
    expect(readFileSync(binary, "utf8")).toBe("#!/bin/sh");
  });

  it("should write nothing from a damaged package", async () => {
    const { source } = await releaseServer("1.2.3", "x");
    const folder = tempHome();
    await expect(downloadPackage(source, "1.2.3", folder)).rejects.toThrow(
      "SHA-256 mismatch",
    );
    expect(readdirSync(folder)).toEqual([]);
  });

  it("should name the file it could not download", async () => {
    const { source } = await releaseServer("1.2.3");
    await expect(downloadPackage(source, "9.9.9", tempHome())).rejects.toThrow(
      /v9\.9\.9.*HTTP 404/,
    );
  });
});

describe("latestVersion", () => {
  const CHECK = ".config/agent-usage/update-check.json";
  const cached = (home: string) =>
    JSON.parse(readFileSync(join(home, CHECK), "utf8"));

  it("should ask GitHub once a day", async () => {
    const { source, requests } = await releaseServer("1.2.3");
    const home = tempHome();
    const ask = () => latestVersion({ HOME: home }, "1.0.0", source.latestUrl);
    expect([await ask(), await ask()]).toEqual(["1.2.3", "1.2.3"]);
    expect(requests).toHaveLength(1);
    const yesterday = cached(home).checked_at - 86_400;
    writeLog(home, CHECK, [{ checked_at: yesterday, latest: "1.1.0" }]);
    expect(await ask()).toBe("1.2.3");
    expect(requests).toHaveLength(2);
  });

  it("should ask again when this binary is newer than the check", async () => {
    const { source, requests } = await releaseServer("1.2.3");
    const env = { HOME: tempHome() };
    await latestVersion(env, "1.0.0", source.latestUrl);
    await latestVersion(env, "1.3.0", source.latestUrl);
    expect(requests).toHaveLength(2);
  });

  it("should not try again the same day after a failure", async () => {
    const { origin, requests } = await fakeServer(() => ({ status: 503 }));
    const env = { HOME: tempHome() };
    expect(await latestVersion(env, "1.0.0", origin)).toBe("1.0.0");
    expect(await latestVersion(env, "1.0.0", origin)).toBe("1.0.0");
    expect(requests).toHaveLength(1);
    expect(cached(env.HOME)).toMatchObject({ latest: "1.0.0" });
  });
});

it("should read the version from a release, without its v", async () => {
  const { source } = await releaseServer("1.2.3");
  expect(await fetchLatest(source.latestUrl, 1000)).toBe("1.2.3");
  const bad = await fakeServer(() => ({ status: 200, body: "{}" }));
  await expect(fetchLatest(bad.origin, 1000)).rejects.toThrow("no tag");
});

describe("update", () => {
  /** Records what an update would do. Nothing is replaced, run or restarted. */
  async function planned(change: Partial<UpdateEffects> = {}) {
    const { source } = await releaseServer("1.2.3");
    const context = fakeContext("http://unused");
    const executable = writeLog(context.env.HOME ?? "", "bin/agent-usage", [
      "old",
    ]);
    const steps: string[] = [];
    const effects: UpdateEffects = {
      current: "1.0.0",
      executable: () => executable,
      isInstalled: () => true,
      versionOf: (binary) => {
        steps.push(`check ${readFileSync(binary, "utf8")}`);
        return "agent-usage 1.2.3\n";
      },
      swap: (_staged, target) => ({
        apply: () => void steps.push(`swap ${basename(target)}`),
        undo: () => void steps.push("undo"),
      }),
      handOver: async (_context, _target, swap) => {
        steps.push("hand over");
        swap.apply();
      },
      refreshAgent: (script) => {
        steps.push(`refresh ${basename(script)}`);
        return true;
      },
      ...change,
    };
    return {
      context,
      steps,
      files: () => readdirSync(dirname(executable)),
      run: (check = false) => update(context, { check }, effects, source),
    };
  }

  it("should check, hand over, swap and refresh, in that order", async () => {
    const { run, steps, files, context } = await planned();
    await run();
    expect(steps).toEqual([
      "check #!/bin/sh",
      "hand over",
      "swap agent-usage",
      "refresh install.sh",
    ]);
    expect(files()).toEqual(["agent-usage"]);
    expect(context.output).toEqual([
      expect.stringMatching(/^Updated .*agent-usage 1\.0\.0 → 1\.2\.3$/),
    ]);
  });

  it("should only report with --check", async () => {
    const { run, steps, context } = await planned();
    await run(true);
    expect(steps).toEqual([]);
    expect(context.output).toEqual([
      "A new version of agent-usage is available: 1.0.0 → 1.2.3\nRun: agent-usage update",
    ]);
  });

  it("should stop when it is already the latest", async () => {
    const { run, steps, context } = await planned({ current: "1.2.3" });
    await run();
    expect(steps).toEqual([]);
    expect(context.output).toEqual([
      "agent-usage 1.2.3 is up to date (latest release 1.2.3)",
    ]);
  });

  it("should change nothing when the new version does not start", async () => {
    for (const version of ["", "agent-usage 1.2.2"]) {
      const { run, steps, files } = await planned({ versionOf: () => version });
      await expect(run()).rejects.toThrow("so nothing was changed");
      expect([steps, files()]).toEqual([[], ["agent-usage"]]);
    }
  });

  it("should leave the sign-in and LaunchAgent to the installed copy", async () => {
    const { run, steps, context } = await planned({ isInstalled: () => false });
    await run();
    expect(steps).toEqual(["check #!/bin/sh", "swap agent-usage"]);
    expect(context.output.at(-1)).toContain("LaunchAgent was left alone");
  });

  it("should download nothing when it may not replace the binary", async () => {
    const { run, steps } = await planned({
      executable: () => {
        throw new Error("only a compiled agent-usage");
      },
    });
    await expect(run()).rejects.toThrow("only a compiled agent-usage");
    expect(steps).toEqual([]);
  });

  it("should point at the installer when the LaunchAgent fails", async () => {
    const { run } = await planned({ refreshAgent: () => false });
    await expect(run()).rejects.toThrow(/refreshing the LaunchAgent.*curl/);
  });
});
