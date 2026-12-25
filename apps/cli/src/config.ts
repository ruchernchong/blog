import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { shortHash } from "./collect.ts";

export const PRODUCTION_ORIGIN = "https://ruchern.dev";

export type Env = Record<string, string | undefined>;

/** `$XDG_CONFIG_HOME/agent-usage`, or `~/.config/agent-usage`. */
export function configDir(env: Env): string {
  const xdg = env.XDG_CONFIG_HOME;
  const base = xdg && isAbsolute(xdg) ? xdg : join(env.HOME ?? "", ".config");
  return join(base, "agent-usage");
}

export function ensureConfigDir(env: Env): string {
  const dir = configDir(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function cachePath(env: Env): string {
  const xdg = env.XDG_CACHE_HOME;
  const base =
    xdg && isAbsolute(xdg) ? xdg : join(env.HOME ?? "", "Library/Caches");
  return join(base, "agent-usage/events.db");
}

/**
 * Reads an `AGENT_USAGE_*` variable, falling back to its `USAGE_INGEST_*` name
 * from before the rename when unset, so existing shells keep working.
 */
export function envVar(env: Env, name: string): string | undefined {
  return env[`AGENT_USAGE_${name}`] ?? env[`USAGE_INGEST_${name}`];
}

/**
 * Ingest endpoint from `--url`, then the environment; defaults to production. A
 * value that is not a URL stops here, because the endpoint also decides whose
 * sign-in is used or removed.
 */
export function resolveEndpoint(url: string | undefined, env: Env): string {
  const explicit = (url ?? envVar(env, "URL") ?? "").trim();
  if (!explicit) return `${PRODUCTION_ORIGIN}/api/usage/ingest`;
  if (!/^https?:\/\//i.test(explicit) || !URL.canParse(explicit)) {
    const variable =
      env.AGENT_USAGE_URL === undefined
        ? "USAGE_INGEST_URL"
        : "AGENT_USAGE_URL";
    const source = url === undefined ? variable : "--url";
    throw new Error(
      `${source}: '${explicit}' is not a URL such as ${PRODUCTION_ORIGIN}/api/usage/ingest`,
    );
  }
  return explicit;
}

/** The server an endpoint belongs to, which login and ingest always share. */
export function originOf(endpoint: string): string {
  return new URL(endpoint).origin;
}

/**
 * Production keeps plain names, so existing installs stay signed in; any other
 * server (a local dev server) gets its own files.
 */
export function scoped(name: string, origin: string): string {
  if (origin === PRODUCTION_ORIGIN) return name;
  return `${name}@${origin.replace(/^.*?:\/\//, "")}`;
}

export function ledgerPath(origin: string, env: Env): string {
  return join(configDir(env), scoped("sent.json", origin));
}

/**
 * The cached OAuth client id. One left in `~/.config/ruchern` by usage-ingest,
 * the collector's old name, moves here first so it is not registered again.
 */
export function clientIdPath(origin: string, env: Env): string {
  const path = join(configDir(env), scoped("client-id", origin));
  const oldDir = join(env.HOME ?? "", ".config/ruchern");
  const old = join(oldDir, scoped("usage-ingest-client-id", origin));
  if (existsSync(path) || !existsSync(old)) return path;
  try {
    ensureConfigDir(env);
    renameSync(old, path);
    rmSync(join(oldDir, "usage-ingest.lock"), { force: true });
    rmSync(join(oldDir, "usage-ingest-update-check.json"), { force: true });
    rmdirSync(oldDir);
  } catch {
    // Not empty, or not movable: the client is registered again if needed.
  }
  return path;
}

/** Writes a 0600 file by rename, so a crash leaves the old one whole. */
export function writePrivate(path: string, value: string): void {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(fd, value);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/**
 * Names this Mac on every ingest, so the server keeps each Mac's rows apart.
 * Derived from the LocalHostName on first use and saved, so renaming the Mac
 * later does not split its history. Hashed so the name never leaves the Mac.
 */
export function deviceId(env: Env): string {
  const path = join(configDir(env), "device-id");
  try {
    const saved = readFileSync(path, "utf8").trim();
    if (saved) return saved;
  } catch {
    // Not saved yet.
  }
  const name = spawnSync("/usr/sbin/scutil", ["--get", "LocalHostName"], {
    encoding: "utf8",
  });
  const host = name.status === 0 ? name.stdout.trim().toLowerCase() : "";
  const id = host ? shortHash(host) : randomBytes(16).toString("base64url");
  ensureConfigDir(env);
  writeFileSync(path, `${id}\n`);
  return id;
}
