import { spawnSync } from "node:child_process";
import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import type { Context } from "./context.ts";

const LABEL = "dev.ruchern.agent-usage";

function plistPath(home: string): string {
  return join(home, `Library/LaunchAgents/${LABEL}.plist`);
}

/** What `install.sh` put on this Mac and is still there. */
export function installedFiles(home: string): string[] {
  return [plistPath(home), join(home, ".local/bin/agent-usage")].filter(
    (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined,
  );
}

/** What uninstalling does to this Mac, passed in so tests never do it. */
export interface UninstallEffects {
  confirm: () => Promise<boolean>;
  /** Returns a warning when unloading fails, so the files still go. */
  unload: (home: string) => string | null;
  remove: (path: string) => void;
}

export const REAL_EFFECTS: UninstallEffects = {
  confirm,
  unload: bootout,
  remove: (path) => rmSync(path, { force: true }),
};

/**
 * Removes the LaunchAgent and the binary. The Keychain sign-in, config folder and
 * log stay, so a reinstall picks up where it left off.
 */
export async function uninstall(
  { env, print }: Context,
  { yes = false }: { yes?: boolean },
  effects: UninstallEffects,
): Promise<void> {
  const home = env.HOME;
  if (!home) throw new Error("home: $HOME is not set");
  const files = installedFiles(home);
  print("This removes:");
  print(`  LaunchAgent ${LABEL}`);
  for (const path of files) print(`  ${path}`);
  if (!yes && !(await effects.confirm())) {
    print("Nothing removed.");
    return;
  }
  const warning = effects.unload(home);
  if (warning) print(`warning: ${warning}`);
  for (const path of files) effects.remove(path);
  print("Uninstalled agent-usage.");
  print(
    "Kept the Keychain sign-in (run `agent-usage auth logout` first to remove it), " +
      "~/.config/agent-usage, ~/Library/Caches/agent-usage and ~/Library/Logs/agent-usage.log.",
  );
}

async function confirm(): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new Error("not a terminal; pass --yes to uninstall without a prompt");
  }
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await prompt.question("Continue? [y/N] ");
    return ["y", "yes"].includes(answer.trim().toLowerCase());
  } finally {
    prompt.close();
  }
}

/**
 * Unloads the LaunchAgent if it is loaded. Returns a warning when that fails, so
 * the files are still removed.
 */
function bootout(home: string): string | null {
  const domain = `gui/${process.getuid?.()}`;
  const loaded = spawnSync("launchctl", ["print", `${domain}/${LABEL}`], {
    stdio: "ignore",
  });
  if (loaded.status !== 0) return null;
  const { status } = spawnSync(
    "launchctl",
    ["bootout", domain, plistPath(home)],
    { stdio: "inherit" },
  );
  return status === 0
    ? null
    : `launchctl bootout ${domain} failed; the LaunchAgent may still be loaded`;
}
