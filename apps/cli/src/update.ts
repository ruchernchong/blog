import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { configDir, type Env, ensureConfigDir, envVar } from "./config.ts";
import type { Context } from "./context.ts";
import { count, isObject, text } from "./decode.ts";
import { type BinarySwap, swapAndHandOver } from "./handover.ts";
import { download, request } from "./http.ts";
import { nowSeconds } from "./oauth.ts";
import { errorMessage } from "./usage-event.ts";
import { BUILD, SOURCE_VERSION, VERSION } from "./version.ts";

const RELEASES = "https://github.com/ruchernchong/blog/releases";
const LATEST_RELEASE_URL =
  "https://api.github.com/repos/ruchernchong/blog/releases/latest";
/** `agent-usage/bin/agent-usage` plus the `agent-usage/macos/` scripts. */
const ASSET = "agent-usage-macos.tar.gz";
const CHECK_INTERVAL_SECONDS = 86_400;
const NOTICE_TIMEOUT_MS = 2000;
const UPDATE_TIMEOUT_MS = 5 * 60_000;
/** The package is well under this; anything bigger is not ours. */
const DOWNLOAD_LIMIT = 64 * 1024 * 1024;

export interface ReleaseSource {
  latestUrl: string;
  downloadBase: string;
}

const GITHUB: ReleaseSource = {
  latestUrl: LATEST_RELEASE_URL,
  downloadBase: `${RELEASES}/download`,
};

/** What installing a release does to this Mac, passed in so tests never do it. */
export interface UpdateEffects {
  /** The version that is running. */
  current: string;
  /** The binary to replace; fails when that would be Bun or Node. */
  executable: () => string;
  /** Whether that is the copy `install.sh` put in place. */
  isInstalled: (executable: string) => boolean;
  /** What the new binary prints for `--version`. */
  versionOf: (binary: string) => string;
  /** Prepares to move the staged binary over the old one. */
  swap: (staged: string, executable: string) => BinarySwap;
  /** Applies the swap and passes the sign-in on. */
  handOver: (
    context: Context,
    executable: string,
    swap: BinarySwap,
  ) => Promise<void>;
  /** Runs the release's `install.sh`; false when it failed. */
  refreshAgent: (script: string) => boolean;
}

export const REAL_EFFECTS: UpdateEffects = {
  current: VERSION,
  executable: () => replaceableExecutable(BUILD, process.execPath),
  isInstalled: (executable) => {
    try {
      const home = process.env.HOME ?? "";
      return realpathSync(join(home, ".local/bin/agent-usage")) === executable;
    } catch {
      return false;
    }
  },
  versionOf: (binary) =>
    spawnSync(binary, ["--version"], { encoding: "utf8", timeout: 60_000 })
      .stdout ?? "",
  swap: createSwap,
  handOver: swapAndHandOver,
  refreshAgent: (script) =>
    spawnSync("bash", [script], { stdio: "inherit" }).status === 0,
};

/**
 * Replaces the running binary with the latest release. The new one is checked
 * before anything changes, so a failure up to then leaves everything working. The release's own `install.sh` then refreshes the
 * LaunchAgent. Any other copy is only replaced: the sign-in and LaunchAgent belong
 * to the installed one.
 */
export async function update(
  context: Context,
  { check = false }: { check?: boolean },
  effects: UpdateEffects,
  source: ReleaseSource = GITHUB,
): Promise<void> {
  const { env, print } = context;
  const { current } = effects;
  const latest = await fetchLatest(source.latestUrl, UPDATE_TIMEOUT_MS).catch(
    (error) => {
      throw new Error(`check the latest release: ${errorMessage(error)}`);
    },
  );
  saveLatest(env, latest);
  if (!isNewer(latest, current)) {
    print(`agent-usage ${current} is up to date (latest release ${latest})`);
    return;
  }
  if (check) {
    print(
      `A new version of agent-usage is available: ${current} → ${latest}\nRun: agent-usage update`,
    );
    return;
  }

  const executable = effects.executable();
  const installed = effects.isInstalled(executable);
  removeLeftovers(dirname(executable));
  const folder = mkdtempSync(join(tmpdir(), "agent-usage-update-"));
  let staged: string | undefined;
  try {
    await downloadPackage(source, latest, folder);
    staged = stageBinary(
      join(folder, "agent-usage/bin/agent-usage"),
      dirname(executable),
    );
    const version = effects.versionOf(staged).trim();
    if (version !== `agent-usage ${latest}`) {
      throw new Error(
        `version ${latest} does not start on this Mac, so nothing was changed`,
      );
    }
    const swap = effects.swap(staged, executable);
    if (installed) await effects.handOver(context, executable, swap);
    else swap.apply();
    rmSync(replacedPath(staged), { force: true });
    print(`Updated ${executable} ${current} → ${latest}`);
    if (!installed) {
      print("Not the installed binary, so the LaunchAgent was left alone.");
      return;
    }
    if (!effects.refreshAgent(join(folder, "agent-usage/macos/install.sh"))) {
      // The binary is already swapped, so running `update` again would only say
      // it is up to date.
      throw new Error(
        `binary updated to ${latest}, but refreshing the LaunchAgent failed; rerun ` +
          `\`curl -fsSL ${RELEASES}/latest/download/install.sh | bash\``,
      );
    }
  } finally {
    if (staged) {
      rmSync(staged, { force: true });
      rmSync(replacedPath(staged), { force: true });
    }
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * The binary an update may replace. Run from source, the running executable is
 * Bun or Node itself, which must never be overwritten.
 */
export function replaceableExecutable(
  build: string | undefined,
  executable: string,
): string {
  if (!build) throw new Error("only a compiled agent-usage can update itself");
  return realpathSync(executable);
}

/**
 * Downloads the release package, and extracts it into `folder` only once its
 * checksum matches.
 */
export async function downloadPackage(
  { downloadBase }: ReleaseSource,
  version: string,
  folder: string,
): Promise<void> {
  const fetchAsset = async (name: string) => {
    const url = `${downloadBase}/v${version}/${name}`;
    try {
      return await download(url, DOWNLOAD_LIMIT, UPDATE_TIMEOUT_MS);
    } catch (error) {
      throw new Error(`download ${url}: ${errorMessage(error)}`);
    }
  };
  const archive = await fetchAsset(ASSET);
  const checksum = await fetchAsset(`${ASSET}.sha256`);
  verifySha256(archive, checksum.toString("utf8"));
  const path = join(folder, ASSET);
  writeFileSync(path, archive);
  const { status } = spawnSync("tar", ["-xzf", path, "-C", folder], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (status !== 0) throw new Error(`extract ${ASSET}: tar failed`);
}

/** Checks `data` against a `shasum -a 256` line (`<hex>  <file>`). */
export function verifySha256(data: Buffer, checksumFile: string): void {
  const expected = checksumFile.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const actual = createHash("sha256").update(data).digest("hex");
  if (expected !== actual) {
    throw new Error(
      `SHA-256 mismatch for ${ASSET}: expected ${expected}, got ${actual}`,
    );
  }
}

const STAGED_PREFIX = ".agent-usage-";
const LEFTOVER_MS = 60 * 60_000;

/** Deletes copies that an interrupted update left, but not one still running. */
export function removeLeftovers(folder: string): void {
  for (const name of readdirSync(folder)) {
    if (!name.startsWith(STAGED_PREFIX)) continue;
    const path = join(folder, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    // ctime, because a kept old binary has the age of its own release.
    if (stat?.isFile() && Date.now() - stat.ctimeMs > LEFTOVER_MS) {
      rmSync(path, { force: true });
    }
  }
}

/**
 * Copies `source` into `folder`, ready to run. It has to be the folder of the
 * binary it will replace: a rename within one folder is never seen half-done.
 */
export function stageBinary(source: string, folder: string): string {
  const staged = join(
    folder,
    `${STAGED_PREFIX}${randomBytes(6).toString("hex")}`,
  );
  try {
    copyFileSync(source, staged);
    chmodSync(staged, 0o755);
    const fd = openSync(staged, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return staged;
  } catch (error) {
    rmSync(staged, { force: true });
    throw new Error(`prepare the new binary: ${errorMessage(error)}`);
  }
}

/** Where the replaced binary stays until the update is over. */
function replacedPath(staged: string): string {
  return `${staged}.replaced`;
}

/**
 * Each step is one rename, so there is always a whole binary at `executable`. The
 * replaced one is kept beside it, so that it can go back.
 */
export function createSwap(staged: string, executable: string): BinarySwap {
  const replaced = replacedPath(staged);
  return {
    apply() {
      rmSync(replaced, { force: true });
      linkSync(executable, replaced);
      renameSync(staged, executable);
    },
    undo() {
      linkSync(executable, staged);
      renameSync(replaced, executable);
    },
  };
}

/**
 * Prints a notice when a newer release exists. Checks GitHub at most once a day,
 * only for a person at a terminal (never the LaunchAgent), and never fails.
 */
export async function notifyUpdate(
  env: Env,
  print: (line: string) => void,
): Promise<void> {
  if (
    VERSION === SOURCE_VERSION ||
    !process.stderr.isTTY ||
    envVar(env, "NO_UPDATE_CHECK") !== undefined
  ) {
    return;
  }
  const latest = await latestVersion(env, VERSION, GITHUB.latestUrl);
  if (isNewer(latest, VERSION)) {
    print(
      `\nA new version of agent-usage is available: ${VERSION} → ${latest}\nRun: agent-usage update`,
    );
  }
}

/** The latest version, from today's cached check when there is one. */
export async function latestVersion(
  env: Env,
  current: string,
  latestUrl: string,
): Promise<string> {
  const cached = readCheck(env);
  // A check from before this binary was installed is out of date too.
  const fresh =
    nowSeconds() - cached.checkedAt < CHECK_INTERVAL_SECONDS &&
    !isNewer(current, cached.latest);
  if (fresh) return cached.latest;
  // Record the attempt even when it fails, so an offline Mac tries again
  // tomorrow and not on every run.
  const latest = await fetchLatest(latestUrl, NOTICE_TIMEOUT_MS).catch(() =>
    isNewer(cached.latest, current) ? cached.latest : current,
  );
  saveLatest(env, latest);
  return latest;
}

function checkPath(env: Env): string {
  return join(configDir(env), "update-check.json");
}

function readCheck(env: Env): { checkedAt: number; latest: string } {
  try {
    const value: unknown = JSON.parse(readFileSync(checkPath(env), "utf8"));
    if (isObject(value)) {
      return { checkedAt: count(value.checked_at), latest: text(value.latest) };
    }
  } catch {
    // Missing or not valid: check now.
  }
  return { checkedAt: 0, latest: "" };
}

function saveLatest(env: Env, latest: string): void {
  try {
    ensureConfigDir(env);
    writeFileSync(
      checkPath(env),
      JSON.stringify({ checked_at: nowSeconds(), latest }),
    );
  } catch {
    // Only a cache for the notice.
  }
}

/** Latest release version from the GitHub API, without the tag's `v`. */
export async function fetchLatest(
  url: string,
  timeoutMs: number,
): Promise<string> {
  const { status, body } = await request(
    url,
    {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "agent-usage",
      },
    },
    timeoutMs,
  );
  if (status !== 200) throw new Error(`HTTP ${status}`);
  const release: unknown = JSON.parse(body);
  const tag = isObject(release) ? text(release.tag_name) : "";
  if (!tag) throw new Error("the release has no tag");
  return tag.replace(/^v+/, "");
}

/** Compares `major.minor.patch`; anything else is never newer. */
export function isNewer(latest: string, current: string): boolean {
  const parse = (version: string) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
    return match?.slice(1).map(Number);
  };
  const [a, b] = [parse(latest), parse(current)];
  if (!a || !b) return false;
  for (const [i, part] of a.entries()) {
    const difference = part - (b[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}
