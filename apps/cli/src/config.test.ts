import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clientIdPath,
  configDir,
  deviceId,
  envVar,
  ledgerPath,
  originOf,
  PRODUCTION_ORIGIN,
  resolveEndpoint,
  writePrivate,
} from "./config.ts";
import { tempHome, writeLog } from "./test-home.ts";

const production = `${PRODUCTION_ORIGIN}/api/usage/ingest`;

it.each([
  [undefined, {}, production],
  ["https://a/x", { AGENT_USAGE_URL: "https://b" }, "https://a/x"],
  [undefined, { AGENT_USAGE_URL: " https://b " }, "https://b"],
  [undefined, { AGENT_USAGE_URL: "  " }, production],
  [undefined, { USAGE_INGEST_URL: "https://c" }, "https://c"],
  [undefined, { VERCEL_URL: "v.app" }, production],
])("should resolve %j with %j", (url, env, want) => {
  expect(resolveEndpoint(url, env)).toBe(want);
});

it.each([
  "blog.localhost",
  "localhost:3000/api/usage/ingest",
  "https://",
  "ftp://a/x",
])("should refuse %j rather than fall back to production", (value) => {
  expect(() => resolveEndpoint(undefined, { AGENT_USAGE_URL: value })).toThrow(
    `AGENT_USAGE_URL: '${value}' is not a URL`,
  );
  expect(() => resolveEndpoint(undefined, { USAGE_INGEST_URL: value })).toThrow(
    `USAGE_INGEST_URL: '${value}' is not a URL`,
  );
  expect(() =>
    resolveEndpoint(value, { AGENT_USAGE_URL: "https://a" }),
  ).toThrow(`--url: '${value}' is not a URL`);
});

it("should prefer the new variable name, even when it is empty", () => {
  expect(envVar({ USAGE_INGEST_X: "old" }, "X")).toBe("old");
  expect(envVar({ AGENT_USAGE_X: "", USAGE_INGEST_X: "old" }, "X")).toBe("");
});

it("should keep one ledger per server", () => {
  const env = { HOME: "/h" };
  const path = (endpoint: string) => ledgerPath(originOf(endpoint), env);
  const dir = "/h/.config/agent-usage";
  expect(path(production)).toBe(`${dir}/sent.json`);
  expect(path("https://blog.localhost/api")).toBe(
    `${dir}/sent.json@blog.localhost`,
  );
  expect(path("http://localhost:3000/api")).toBe(
    `${dir}/sent.json@localhost:3000`,
  );
});

it("should ignore a relative XDG_CONFIG_HOME", () => {
  expect(configDir({ HOME: "/h", XDG_CONFIG_HOME: "/x" })).toBe(
    "/x/agent-usage",
  );
  expect(configDir({ HOME: "/h", XDG_CONFIG_HOME: "rel" })).toBe(
    "/h/.config/agent-usage",
  );
});

it("should keep the first device id", () => {
  const home = tempHome();
  const id = deviceId({ HOME: home });
  expect(id).toMatch(/^[\w-]{16,22}$/);
  const path = join(home, ".config/agent-usage/device-id");
  expect(readFileSync(path, "utf8")).toBe(`${id}\n`);
  writeLog(home, ".config/agent-usage/device-id", ["saved-id\n"]);
  expect(deviceId({ HOME: home })).toBe("saved-id");
});

it("should replace a private file whole and leave nothing behind", () => {
  const home = tempHome();
  const path = join(home, "file");
  writePrivate(path, "one");
  writePrivate(path, "two");
  expect(readFileSync(path, "utf8")).toBe("two");
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(readdirSync(home)).toEqual(["file"]);
});

describe("clientIdPath", () => {
  it("should move the client id usage-ingest left", () => {
    const home = tempHome();
    const old = ".config/ruchern";
    writeLog(home, `${old}/usage-ingest-client-id`, ["legacy\n"]);
    writeLog(home, `${old}/usage-ingest.lock`, [""]);
    writeLog(home, `${old}/usage-ingest-update-check.json`, ["{}"]);
    const path = clientIdPath(PRODUCTION_ORIGIN, { HOME: home });
    expect(readFileSync(path, "utf8")).toBe("legacy\n");
    expect(existsSync(join(home, old))).toBe(false);
  });

  it("should prefer the current client id", () => {
    const home = tempHome();
    const old = ".config/ruchern/usage-ingest-client-id";
    writeLog(home, old, ["stale"]);
    writeLog(home, ".config/agent-usage/client-id", ["current"]);
    const path = clientIdPath(PRODUCTION_ORIGIN, { HOME: home });
    expect(readFileSync(path, "utf8")).toBe("current");
    expect(existsSync(join(home, old))).toBe(true);
  });
});
