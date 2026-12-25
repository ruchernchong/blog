import { spawnSync } from "node:child_process";
import { type Context, loginCommand } from "./context.ts";
import type { Keychain } from "./keychain.ts";
import { withLock } from "./lock.ts";
import { TOKEN_LOCK } from "./oauth.ts";
import { ACCOUNT, parseTokens, SERVICE } from "./tokens.ts";

/** Ending the update half-way would lose the sign-in, so these wait. */
const SIGNALS = ["SIGINT", "SIGHUP", "SIGTERM"] as const;

/** Puts the new binary in place of the running one, and back again. */
export interface BinarySwap {
  apply: () => void;
  undo: () => void;
}

type Import = (executable: string, tokens: string) => boolean;

/**
 * Replaces the running binary without signing the user out or making macOS ask
 * again, which the LaunchAgent could not answer.
 *
 * Do not reorder these steps, or save from any other file name, without trying
 * several updates in a row on a real Mac with a throwaway item. Only a failed swap
 * fails the update. At worst macOS asks once.
 */
export async function swapAndHandOver(
  context: Context,
  executable: string,
  swap: BinarySwap,
  importInto: Import = runImport,
): Promise<void> {
  const { keychain, print } = context;
  let applied = false;
  const apply = () => {
    swap.apply();
    applied = true;
  };
  const asksOnce = () =>
    print("macOS may ask once to let the new version read your sign-in.");
  const ignore = () => {};
  try {
    await withLock(context, TOKEN_LOCK, async () => {
      const tokens = await keychain.get(SERVICE, ACCOUNT);
      if (tokens === null) return;
      print("Passing your sign-in to the new version…");
      // Until here the update can still be cancelled.
      for (const signal of SIGNALS) process.on(signal, ignore);
      await keychain.delete(SERVICE, ACCOUNT);
      try {
        apply();
        if (tryImport(importInto, executable, tokens)) return;
        swap.undo();
        applied = false;
      } catch {
        // Not swapped, or not swapped back: still try to keep the sign-in.
      }
      try {
        await keychain.set(SERVICE, ACCOUNT, tokens);
      } catch {
        print(`The sign-in could not be kept. Run: ${loginCommand(context)}`);
        return;
      }
      asksOnce();
    });
  } catch {
    asksOnce();
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore);
  }
  if (!applied) apply();
}

function tryImport(
  importInto: Import,
  executable: string,
  tokens: string,
): boolean {
  try {
    return importInto(executable, tokens);
  } catch {
    return false;
  }
}

function runImport(executable: string, tokens: string): boolean {
  const { status } = spawnSync(executable, ["auth", "import"], {
    input: tokens,
    stdio: ["pipe", "ignore", "ignore"],
    timeout: 30_000,
    // Its own process group, so Ctrl-C cannot stop it between saving and exiting.
    detached: true,
  } as Parameters<typeof spawnSync>[2]);
  return status === 0;
}

/**
 * The receiving side. The updating process holds the token lock while this runs,
 * so taking it here would wait forever.
 */
export async function importSignIn(
  keychain: Keychain,
  tokens: string,
): Promise<void> {
  if (!parseTokens(tokens).clientId) throw new Error("no sign-in to import");
  await keychain.set(SERVICE, ACCOUNT, tokens);
}
