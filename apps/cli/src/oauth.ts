import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  clientIdPath,
  ensureConfigDir,
  ledgerPath,
  writePrivate,
} from "./config.ts";
import { type Context, loginCommand } from "./context.ts";
import { count, isObject, type JsonObject, text } from "./decode.ts";
import { request } from "./http.ts";
import { withLock } from "./lock.ts";
import {
  deleteTokens,
  ensureTokensWritable,
  notSignedIn,
  saveTokens,
  storedTokens,
  type Tokens,
} from "./tokens.ts";
import { errorMessage } from "./usage-event.ts";

const SCOPES = "openid profile email offline_access mcp";
const CLIENT_NAME = "agent-usage";
const CALLBACK_PORT = 8741;
const LOGIN_TIMEOUT_MS = 5 * 60_000;
/**
 * Longer than the server function may run. The server uses up the old refresh
 * token before it answers, so giving up early would lose the new one.
 */
const REFRESH_TIMEOUT_MS = 330_000;
/** Treat a token as expired a little early, so it lasts through a run. */
const EXPIRY_MARGIN_SECONDS = 60;
const DEFAULT_EXPIRY_SECONDS = 3600;

export const TOKEN_LOCK = "tokens.lock";

interface Discovery {
  authorize: string;
  token: string;
  register: string;
  userinfo: string;
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export interface LoginOptions {
  openBrowser?: (url: string, print: Context["print"]) => void;
  /** The server only accepts the default; tests run on a free port. */
  port?: number;
}

export async function login(
  context: Context,
  { openBrowser = openInBrowser, port = CALLBACK_PORT }: LoginOptions = {},
): Promise<void> {
  const { env, origin, print } = context;
  // Any Keychain prompt comes first, not after the browser part has succeeded.
  await ensureTokensWritable(context);
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const discovery = await discover(context);
  const verifier = randomToken(32);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomToken(16);
  const authorizeUrl = (clientId: string) => {
    const url = new URL(discovery.authorize);
    for (const [key, value] of Object.entries({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: resourceOf(context),
    })) {
      url.searchParams.append(key, value);
    }
    return url.href;
  };
  const forgetClient = () => rmSync(clientIdPath(origin, env), { force: true });

  let clientId = await loadOrRegisterClient(context, discovery, redirectUri);
  // A server that no longer knows the cached client (its database was reset)
  // sends the browser to its login page and never to the callback, so check
  // first and register again rather than wait out the timeout.
  if (await isUnknownClient(authorizeUrl(clientId))) {
    forgetClient();
    clientId = await loadOrRegisterClient(context, discovery, redirectUri);
  }

  let code: string;
  try {
    code = await waitForCode(port, state, () => {
      print("Opening the browser to sign in…");
      openBrowser(authorizeUrl(clientId), print);
    });
  } catch (error) {
    if (!errorMessage(error).includes("invalid_target")) throw error;
    forgetClient();
    throw new Error(
      `${errorMessage(error)} (cached client dropped — run: ${loginCommand(context)})`,
    );
  }

  const tokens = await requestTokens(context, discovery.token, clientId, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  tokens.email = await fetchEmail(context, discovery, tokens.accessToken);
  await withLock(context, TOKEN_LOCK, () => saveTokens(context, tokens));
  const who = tokens.email ? ` as ${tokens.email}` : "";
  print(`Signed in${who}. Ingest requires an admin account.`);
}

export async function logout(context: Context): Promise<void> {
  const { env, origin, print } = context;
  await withLock(context, TOKEN_LOCK, () => deleteTokens(context));
  rmSync(clientIdPath(origin, env), { force: true });
  // A later sign-in may point at another account or database: send everything.
  rmSync(ledgerPath(origin, env), { force: true });
  print("Signed out.");
}

/** Shows the stored sign-in without any network call. Fails when signed out. */
export async function status(context: Context): Promise<void> {
  const report = statusReport(
    context.origin,
    await storedTokens(context),
    nowSeconds(),
  );
  for (const line of report.lines) context.print(line);
  if (!report.signedIn) throw new Error(notSignedIn(context));
}

export function statusReport(
  origin: string,
  tokens: Tokens | null,
  now: number,
): { lines: string[]; signedIn: boolean } {
  const server = `Server:        ${origin}`;
  if (!tokens) {
    return {
      lines: [server, "Signed in:     no (no tokens stored)"],
      signedIn: false,
    };
  }
  const accessValid = tokens.accessToken !== "" && now < tokens.expiryUnix;
  const signedIn = accessValid || tokens.refreshToken !== "";
  const who = tokens.email ? ` as ${tokens.email}` : "";
  const expiry = formatMinute(new Date(tokens.expiryUnix * 1000));
  const access = !tokens.accessToken
    ? "none"
    : accessValid
      ? `valid until ${expiry}`
      : `expired ${expiry}`;
  return {
    lines: [
      server,
      `Signed in:     ${signedIn ? `yes${who}` : `no (session expired${who})`}`,
      `Access token:  ${access}`,
      `Refresh token: ${tokens.refreshToken ? "stored" : "none"}`,
    ],
    signedIn,
  };
}

function formatMinute(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}` +
    ` ${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * An access token that is good for this run, refreshed if needed. Better Auth
 * rotates refresh tokens and revokes the whole family when one is reused, so two
 * runs refreshing at once would both be signed out. The lock covers load,
 * refresh and save, so the second run reads what the first one saved, and the
 * save is known to work before the old refresh token is used up.
 */
export function bearerToken(context: Context): Promise<string> {
  return withLock(context, TOKEN_LOCK, async () => {
    const tokens = await storedTokens(context);
    if (!tokens) throw new Error(notSignedIn(context));
    if (tokens.accessToken && nowSeconds() < tokens.expiryUnix) {
      return tokens.accessToken;
    }
    if (!tokens.refreshToken) throw new Error(notSignedIn(context));
    await ensureTokensWritable(context);
    const { token } = await discover(context);
    let refreshed: Tokens;
    try {
      refreshed = await requestTokens(
        context,
        token,
        tokens.clientId,
        { grant_type: "refresh_token", refresh_token: tokens.refreshToken },
        REFRESH_TIMEOUT_MS,
      );
    } catch (error) {
      throw new Error(
        `token refresh failed (${errorMessage(error)}) — run: ${loginCommand(context)}`,
      );
    }
    refreshed.refreshToken ||= tokens.refreshToken;
    refreshed.email = tokens.email;
    await saveTokens(context, refreshed);
    return refreshed.accessToken;
  });
}

function resourceOf({ origin }: Context): string {
  return `${origin}/api/auth`;
}

/** Never fails: anything missing falls back to the server's usual paths. */
async function discover({ origin }: Context): Promise<Discovery> {
  const base = `${origin}/api/auth`;
  let config: JsonObject = {};
  try {
    const { status, body } = await request(
      `${base}/.well-known/openid-configuration`,
      { headers: { origin } },
    );
    const parsed: unknown = status === 200 ? JSON.parse(body) : null;
    if (isObject(parsed)) config = parsed;
  } catch {
    // Offline or not JSON.
  }
  const pick = (name: string, path: string) => {
    const value = config[name];
    return typeof value === "string" && value
      ? value
      : `${base}/oauth2/${path}`;
  };
  return {
    authorize: pick("authorization_endpoint", "authorize"),
    token: pick("token_endpoint", "token"),
    register: pick("registration_endpoint", "register"),
    userinfo: pick("userinfo_endpoint", "userinfo"),
  };
}

/**
 * Requests the authorize URL without following its redirect, to see whether the
 * server rejects the client. A network failure counts as known, so login still
 * opens the browser.
 */
async function isUnknownClient(authorizeUrl: string): Promise<boolean> {
  try {
    const { headers } = await request(authorizeUrl, { redirect: "manual" });
    const location = headers.get("location");
    if (!location) return false;
    const { searchParams } = new URL(location, authorizeUrl);
    return searchParams.getAll("error").includes("invalid_client");
  } catch {
    return false;
  }
}

async function loadOrRegisterClient(
  context: Context,
  discovery: Discovery,
  redirectUri: string,
): Promise<string> {
  const { env, origin } = context;
  const path = clientIdPath(origin, env);
  try {
    const saved = readFileSync(path, "utf8").trim();
    if (saved) return saved;
  } catch {
    // Not registered yet.
  }
  const { status, body } = await request(discovery.register, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      application_type: "native",
      token_endpoint_auth_method: "none",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: SCOPES,
      resources: [resourceOf(context)],
    }),
  });
  if (!isSuccess(status)) {
    throw new Error(`client registration ${status}: ${body.trim()}`);
  }
  const clientId = text(parseObject(body)?.client_id);
  if (!clientId) throw new Error("client registration: missing client_id");
  ensureConfigDir(env);
  writePrivate(path, `${clientId}\n`);
  return clientId;
}

/**
 * Listens on this Mac for the browser to come back with a code. `onReady` runs
 * once the server is listening, so the redirect can never arrive too early.
 */
function waitForCode(
  port: number,
  state: string,
  onReady: () => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((incoming, response) => {
      const outcome = readCallback(incoming, state);
      respond(response, outcome.status, outcome.message);
      if (outcome.code !== undefined) finish(() => resolve(outcome.code ?? ""));
      else if (outcome.error) finish(() => reject(new Error(outcome.error)));
    });
    const timer = setTimeout(
      () => finish(() => reject(new Error("login timed out"))),
      LOGIN_TIMEOUT_MS,
    );
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      server.close();
      settle();
    };
    server.on("error", (error) => {
      finish(() =>
        reject(
          new Error(
            `listen 127.0.0.1:${port}: ${error.message} (is another login in progress?)`,
          ),
        ),
      );
    });
    server.listen(port, "127.0.0.1", onReady);
  });
}

interface CallbackOutcome {
  status: number;
  /** Shown in the browser. */
  message: string;
  code?: string;
  error?: string;
}

/** Anything but `/callback` (a favicon request) has neither code nor error. */
export function readCallback(
  { url = "/" }: Pick<IncomingMessage, "url">,
  state: string,
): CallbackOutcome {
  const parsed = URL.canParse(url, "http://127.0.0.1")
    ? new URL(url, "http://127.0.0.1")
    : null;
  if (parsed?.pathname !== "/callback") {
    return { status: 404, message: "not found" };
  }
  const query = parsed.searchParams;
  const error = query.get("error");
  if (error !== null) {
    const description = query.get("error_description");
    return {
      status: 200,
      message: "Sign-in failed. You can close this tab.",
      error: description === null ? error : `${error}: ${description}`,
    };
  }
  if (query.get("state") !== state) {
    return {
      status: 400,
      message: "state mismatch",
      error: "oauth state mismatch",
    };
  }
  const code = query.get("code");
  if (!code) {
    return {
      status: 400,
      message: "missing code",
      error: "oauth missing code",
    };
  }
  return {
    status: 200,
    message: "Signed in. You can close this tab.",
    code,
  };
}

function respond(
  response: ServerResponse,
  status: number,
  message: string,
): void {
  response.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    connection: "close",
  });
  response.end(message);
}

function openInBrowser(url: string, print: Context["print"]): void {
  spawn("open", [url], { stdio: "ignore" }).on("error", () => print(url));
}

async function requestTokens(
  { origin }: Context,
  tokenUrl: string,
  clientId: string,
  form: Record<string, string>,
  timeoutMs?: number,
): Promise<Tokens> {
  const { status, body } = await request(
    tokenUrl,
    {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({
        ...form,
        client_id: clientId,
        resource: `${origin}/api/auth`,
      }),
    },
    timeoutMs,
  );
  if (!isSuccess(status)) {
    throw new Error(`token endpoint ${status}: ${body.trim()}`);
  }
  const parsed = parseObject(body);
  const accessToken = text(parsed?.access_token);
  if (!accessToken) throw new Error("token endpoint: missing access_token");
  const expiresIn = count(parsed?.expires_in);
  return {
    accessToken,
    refreshToken: text(parsed?.refresh_token),
    expiryUnix:
      nowSeconds() +
      (expiresIn > 0 ? expiresIn : DEFAULT_EXPIRY_SECONDS) -
      EXPIRY_MARGIN_SECONDS,
    clientId,
    email: "",
  };
}

/** Only shown to the user, so any failure is an empty email. */
async function fetchEmail(
  { origin }: Context,
  { userinfo }: Discovery,
  accessToken: string,
): Promise<string> {
  try {
    const { body } = await request(userinfo, {
      headers: { authorization: `Bearer ${accessToken}`, origin },
    });
    return text(parseObject(body)?.email);
  } catch {
    return "";
  }
}

function parseObject(raw: string): JsonObject | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function randomToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}
