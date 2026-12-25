import { version } from "../package.json" with { type: "json" };

/** CI stamps the release version into package.json before it compiles. */
export const VERSION: string = version;

/** The committed version, which only a build from a checkout has. */
export const SOURCE_VERSION = "0.0.0";

/** Replaced by the `compile` script. Not an environment variable, so none can fake it. */
declare const __AGENT_USAGE_BUILD__: string | undefined;

/**
 * New for every compiled build. Undefined when run from source, where the running
 * executable is Bun itself.
 */
export const BUILD: string | undefined =
  typeof __AGENT_USAGE_BUILD__ === "string" ? __AGENT_USAGE_BUILD__ : undefined;
