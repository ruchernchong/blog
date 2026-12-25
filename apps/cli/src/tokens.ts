import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  configDir,
  ensureConfigDir,
  PRODUCTION_ORIGIN,
  scoped,
  writePrivate,
} from "./config.ts";
import { type Context, loginCommand } from "./context.ts";
import { count, isObject, text } from "./decode.ts";

/** Every version has used this Keychain item, so nobody signs in again. */
export const SERVICE = "dev.ruchern.agent-usage";
/** The service from before the rename; its item moves to {@link SERVICE}. */
export const LEGACY_SERVICE = "dev.ruchern.usage-ingest";
export const ACCOUNT = "oauth-tokens";

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiryUnix: number;
  clientId: string;
  email: string;
}

/** The JSON every version has stored, so any of them can read it. */
export function serialiseTokens(tokens: Tokens): string {
  return JSON.stringify({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken || undefined,
    expiry_unix: tokens.expiryUnix,
    client_id: tokens.clientId,
    email: tokens.email || undefined,
  });
}

export function parseTokens(raw: string): Tokens {
  const value: unknown = JSON.parse(raw);
  if (!isObject(value)) throw new Error("the stored sign-in is not valid");
  return {
    accessToken: text(value.access_token),
    refreshToken: text(value.refresh_token),
    expiryUnix: count(value.expiry_unix),
    clientId: text(value.client_id),
    email: text(value.email),
  };
}

export function notSignedIn(context: Context): string {
  return `not signed in — run: ${loginCommand(context)}`;
}

/** The stored tokens, or null when nothing is stored for this server. */
export async function storedTokens(context: Context): Promise<Tokens | null> {
  const store = tokenStore(context);
  let raw = await store.get(SERVICE);
  if (raw === null) {
    raw = await store.get(LEGACY_SERVICE);
    if (raw === null) return null;
    await store.set(SERVICE, raw);
    // Already safe under the new name; a leftover is never read again.
    await store.delete(LEGACY_SERVICE).catch(() => {});
  }
  return parseTokens(raw);
}

export async function saveTokens(
  context: Context,
  tokens: Tokens,
): Promise<void> {
  await tokenStore(context).set(SERVICE, serialiseTokens(tokens));
}

/**
 * Fails unless new tokens could be saved. Refreshing uses up the old refresh
 * token, so this has to be known first.
 */
export function ensureTokensWritable(context: Context): Promise<void> {
  return tokenStore(context).ensureWritable(SERVICE);
}

/**
 * Removes both items, so an old one cannot sign the user back in. macOS can refuse
 * to delete, and emptying the item signs the user out just the same.
 */
export async function deleteTokens(context: Context): Promise<void> {
  const store = tokenStore(context);
  for (const service of [SERVICE, LEGACY_SERVICE]) {
    try {
      await store.delete(service);
    } catch {
      await store.set(service, "{}");
    }
  }
}

interface TokenStore {
  get(service: string): Promise<string | null>;
  ensureWritable(service: string): Promise<void>;
  set(service: string, value: string): Promise<void>;
  delete(service: string): Promise<void>;
}

/**
 * Production tokens live in the login Keychain. Any other server keeps them in
 * a 0600 file: macOS treats every rebuild as a new app and would ask for the
 * login password each time.
 */
function tokenStore({ env, origin, keychain }: Context): TokenStore {
  if (origin === PRODUCTION_ORIGIN) {
    return {
      get: (service) => keychain.get(service, ACCOUNT),
      ensureWritable: (service) => keychain.ensureWritable(service, ACCOUNT),
      set: (service, value) => keychain.set(service, ACCOUNT, value),
      delete: (service) => keychain.delete(service, ACCOUNT),
    };
  }
  const path = (service: string) =>
    join(configDir(env), `${service}.${scoped(ACCOUNT, origin)}.json`);
  return {
    async get(service) {
      return existsSync(path(service))
        ? readFileSync(path(service), "utf8")
        : null;
    },
    async ensureWritable() {
      ensureConfigDir(env);
    },
    async set(service, value) {
      ensureConfigDir(env);
      writePrivate(path(service), value);
    },
    async delete(service) {
      rmSync(path(service), { force: true });
    },
  };
}
