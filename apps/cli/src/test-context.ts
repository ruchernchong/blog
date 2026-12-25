import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { onTestFinished } from "vitest";
import { type Context, createContext } from "./context.ts";
import type { Keychain } from "./keychain.ts";
import { nowSeconds } from "./oauth.ts";
import { tempHome, writeLog } from "./test-home.ts";
import { saveTokens, type Tokens } from "./tokens.ts";

export interface FakeKeychain extends Keychain {
  items: Map<string, string>;
}

/** An in-memory Keychain, so no test can reach the real one. */
export function fakeKeychain(): FakeKeychain {
  const items = new Map<string, string>();
  const key = (service: string, account: string) => `${service}/${account}`;
  return {
    items,
    get: async (service, account) => items.get(key(service, account)) ?? null,
    ensureWritable: async () => {},
    set: async (service, account, value) => {
      items.set(key(service, account), value);
    },
    delete: async (service, account) => {
      items.delete(key(service, account));
    },
  };
}

export interface FakeContext extends Context {
  output: string[];
  keychain: FakeKeychain;
}

/** A context with its own home folder, signed out, for the server at `origin`. */
export function fakeContext(origin: string, url?: string): FakeContext {
  const home = tempHome();
  writeLog(home, ".config/agent-usage/device-id", ["device"]);
  const output: string[] = [];
  const keychain = fakeKeychain();
  const env = { HOME: home, AGENT_USAGE_URL: `${origin}/api/usage/ingest` };
  return {
    ...createContext(env, url, keychain, (line) => output.push(line)),
    keychain,
    output,
  };
}

export function fakeTokens(change: Partial<Tokens> = {}): Tokens {
  return {
    accessToken: "access",
    refreshToken: "refresh",
    expiryUnix: nowSeconds() + 600,
    clientId: "client",
    email: "me@example.com",
    ...change,
  };
}

export function signIn(
  context: Context,
  change?: Partial<Tokens>,
): Promise<void> {
  return saveTokens(context, fakeTokens(change));
}

export interface FakeRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export interface FakeReply {
  status: number;
  body?: string | Buffer;
  headers?: Record<string, string>;
}

/** A local HTTP server that records requests, closed when the test ends. */
export async function fakeServer(
  answer: (request: FakeRequest) => FakeReply | Promise<FakeReply>,
): Promise<{ origin: string; requests: FakeRequest[] }> {
  const requests: FakeRequest[] = [];
  const server = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const url = new URL(incoming.url ?? "/", "http://fake");
    const request: FakeRequest = {
      method: incoming.method ?? "",
      path: url.pathname,
      query: url.searchParams,
      headers: incoming.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    };
    requests.push(request);
    const { status, body = "", headers = {} } = await answer(request);
    response.writeHead(status, { connection: "close", ...headers });
    response.end(body);
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  onTestFinished(() => {
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, requests };
}

/** A port nothing is listening on. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
