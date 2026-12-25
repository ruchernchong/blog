import { closeSync, constants, openSync } from "node:fs";
import { join } from "node:path";
import { ensureConfigDir } from "./config.ts";
import type { Context } from "./context.ts";

/**
 * Darwin's O_EXLOCK (`sys/fcntl.h`), which `fs.constants` leaves out: opening
 * waits for, and takes, an exclusive lock. It is the same lock that
 * releases up to v1.67 take, so an old and a new version exclude each other.
 */
const O_EXLOCK = 0x20;

/**
 * Runs `work` while holding an exclusive lock on a file in the config folder,
 * shared by every agent-usage process. Waits for whoever holds it, and says so.
 * Do not nest two locks with the same name: the second would wait forever.
 */
export async function withLock<T>(
  { env, print }: Pick<Context, "env" | "print">,
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const path = join(ensureConfigDir(env), name);
  const flags = constants.O_RDWR | constants.O_CREAT | O_EXLOCK;
  let fd: number;
  try {
    fd = openSync(path, flags | constants.O_NONBLOCK, 0o600);
  } catch (error) {
    if (!isHeld(error)) throw error;
    print(
      "Waiting for another agent-usage run; it may be waiting for a macOS Keychain prompt.",
    );
    fd = openSync(path, flags, 0o600);
  }
  try {
    return await work();
  } finally {
    // Closing the file releases the lock, as does the process ending.
    closeSync(fd);
  }
}

function isHeld(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EAGAIN";
}
