import { type Env, originOf, resolveEndpoint } from "./config.ts";
import type { Keychain } from "./keychain.ts";

/** Everything a command needs from outside, so tests can replace all of it. */
export interface Context {
  env: Env;
  /** Where rows are sent. */
  endpoint: string;
  /** The server behind `endpoint`, which also issues the sign-in. */
  origin: string;
  /** Whether `--url` chose the server, which `auth login` cannot be given. */
  fromFlag: boolean;
  keychain: Keychain;
  print: (line: string) => void;
}

export function createContext(
  env: Env,
  url: string | undefined,
  keychain: Keychain,
  print: (line: string) => void,
): Context {
  const endpoint = resolveEndpoint(url, env);
  return {
    env,
    endpoint,
    origin: originOf(endpoint),
    fromFlag: url !== undefined,
    keychain,
    print,
  };
}

/** The command that signs in to this run's server. */
export function loginCommand({ fromFlag, origin }: Context): string {
  return fromFlag
    ? `AGENT_USAGE_URL=${origin} agent-usage auth login`
    : "agent-usage auth login";
}
