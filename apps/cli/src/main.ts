import { readFileSync } from "node:fs";
import { type CollectResult, collect, formatTable } from "./collect.ts";
import {
  helpFor,
  type Invocation,
  parseCommand,
  UsageError,
} from "./commands.ts";
import { completionScript } from "./completions.ts";
import { cachePath, type Env } from "./config.ts";
import { type Context, createContext } from "./context.ts";
import { type Actions, dispatch } from "./dispatch.ts";
import { type EventCache, NO_CACHE, openEventCache } from "./event-cache.ts";
import { importSignIn } from "./handover.ts";
import { ingest } from "./ingest.ts";
import { NO_KEYCHAIN } from "./keychain.ts";
import { macosKeychain } from "./keychain-macos.ts";
import { login, logout, status } from "./oauth.ts";
import { REAL_EFFECTS as UNINSTALL_EFFECTS, uninstall } from "./uninstall.ts";
import {
  notifyUpdate,
  REAL_EFFECTS as UPDATE_EFFECTS,
  update,
} from "./update.ts";
import { errorMessage } from "./usage-event.ts";
import { BUILD, VERSION } from "./version.ts";

/** Commands whose output is for a program, or that report versions themselves. */
const NO_NOTICE = new Set([
  "completions",
  "update",
  "uninstall",
  "run",
  "auth import",
]);

async function main(args: string[]): Promise<number> {
  let invocation: Invocation;
  try {
    invocation = parseCommand(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(
      `error: ${error.message}\n\n${helpFor(error.command, error.path)}`,
    );
    return 2;
  }
  const { command, path, values } = invocation;
  if (values.help) {
    console.log(helpFor(command, path));
    return 0;
  }
  if (values.version) {
    console.log(`agent-usage ${VERSION}`);
    return 0;
  }
  let code = 0;
  try {
    const url = typeof values.url === "string" ? values.url : undefined;
    const context = createContext(
      process.env,
      url,
      BUILD ? macosKeychain() : NO_KEYCHAIN,
      (line) => console.log(line),
    );
    code = await dispatch(invocation, context, ACTIONS);
  } catch (error) {
    // `auth status` reports being signed out as its result, not as a fault.
    const prefix = path === "auth status" ? "" : `${command.name}: `;
    console.error(`${prefix}${errorMessage(error)}`);
    code = 1;
  }
  if (!NO_NOTICE.has(path) && !values.json) {
    await notifyUpdate(process.env, (line) => console.error(line));
  }
  return code;
}

const ACTIONS: Actions = {
  async measure({ env, print }, { json, useCache }) {
    const { agents, eventCount, stats } = collectHome(env, useCache);
    print(
      json
        ? JSON.stringify({ agents, eventCount, stats }, null, 2)
        : formatTable(stats),
    );
  },
  async ingest(context, { useCache, ...options }) {
    await ingest(context, collectHome(context.env, useCache), options);
  },
  run: scheduledRun,
  login: (context) => login(context),
  logout,
  status,
  importSignIn: ({ keychain }) =>
    importSignIn(keychain, readFileSync(0, "utf8")),
  update: (context, options) => update(context, options, UPDATE_EFFECTS),
  uninstall: (context, options) =>
    uninstall(context, options, UNINSTALL_EFFECTS),
  async completions({ print }, shell) {
    print(completionScript(shell));
  },
};

/** An `ingest` between lines that show in the log where each run starts and ends. */
async function scheduledRun(context: Context): Promise<number> {
  const started = performance.now();
  context.print(`=== ${logTime(new Date())} start`);
  let code = 0;
  try {
    await ingest(context, collectHome(context.env, true));
  } catch (error) {
    console.error(`ingest: ${errorMessage(error)}`);
    code = 1;
  }
  const seconds = Math.floor((performance.now() - started) / 1000);
  context.print(
    `=== ${logTime(new Date())} end exit=${code} duration=${seconds}s`,
  );
  return code;
}

/** `2026-12-25 00:17:12 +0800` */
function logTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const zone = Math.abs(offset);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    ` ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    ` ${offset < 0 ? "-" : "+"}${pad(Math.floor(zone / 60))}${pad(zone % 60)}`
  );
}

function collectHome(env: Env, useCache: boolean): CollectResult {
  const home = env.HOME;
  if (!home) throw new Error("home: $HOME is not set");
  checkTimezone(env.TZ);
  let cache = NO_CACHE;
  if (useCache) {
    try {
      cache = openCache(env);
    } catch (error) {
      warn(`cache: ${errorMessage(error)}`);
    }
  }
  const result = collect(home, cache);
  try {
    cache.close();
  } catch (error) {
    warn(`cache: ${errorMessage(error)}`);
  }
  for (const warning of result.warnings) warn(warning);
  return result;
}

/**
 * Every build has a new id, so a new build re-reads the logs. Run from source,
 * the parsers can change at any time, so there is no id and no cache.
 */
function openCache(env: Env): EventCache {
  return BUILD ? openEventCache(cachePath(env), BUILD) : NO_CACHE;
}

/**
 * JavaScript only knows named timezones and quietly uses UTC for the other forms
 * TZ allows, such as "SGT-8" or a file path. That would put usage on the wrong
 * day, so stop instead.
 */
function checkTimezone(zone: string | undefined): void {
  if (!zone) return;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone.replace(/^:/, "") });
  } catch {
    throw new Error(
      `TZ: '${zone}' is not a timezone name such as Asia/Singapore`,
    );
  }
}

function warn(message: string): void {
  console.error(`warning: ${message}`);
}

process.exitCode = await main(process.argv.slice(2));
