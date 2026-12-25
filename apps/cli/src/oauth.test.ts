import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { clientIdPath, ledgerPath, PRODUCTION_ORIGIN } from "./config.ts";
import {
  bearerToken,
  login,
  logout,
  nowSeconds,
  readCallback,
  status,
  statusReport,
} from "./oauth.ts";
import {
  type FakeContext,
  type FakeReply,
  type FakeRequest,
  fakeContext,
  fakeServer,
  fakeTokens,
  freePort,
  signIn,
} from "./test-context.ts";
import { storedTokens } from "./tokens.ts";

const json = (value: unknown, code = 200): FakeReply => ({
  status: code,
  body: JSON.stringify(value),
});

function write(path: string, value: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}

/** An OAuth server that knows one client; `override` changes single answers. */
async function oauthServer(
  override: (
    request: FakeRequest,
  ) => FakeReply | undefined | Promise<FakeReply | undefined> = () => undefined,
) {
  const server = await fakeServer(async (request) => {
    const changed = await override(request);
    if (changed) return changed;
    switch (request.path) {
      case "/api/auth/oauth2/register":
        return json({ client_id: "registered" }, 201);
      case "/api/auth/oauth2/authorize": {
        const known = request.query.get("client_id") === "registered";
        const location = known ? "/login" : "/error?error=invalid_client";
        return { status: 302, headers: { location } };
      }
      case "/api/auth/oauth2/token":
        return json({
          access_token: "new-access",
          refresh_token: "new-refresh",
          expires_in: 600,
        });
      case "/api/auth/oauth2/userinfo":
        return json({ email: "me@example.com" });
      default:
        return { status: 404 };
    }
  });
  return {
    ...server,
    to: (path: string) =>
      server.requests.filter((request) => request.path.endsWith(path)),
  };
}

/** Plays the browser: returns to the callback with whatever `answer` gives. */
async function signInWith(
  context: FakeContext,
  answer: (authorize: URL) => Record<string, string>,
) {
  const port = await freePort();
  let authorize = new URL("http://unset");
  await login(context, {
    port,
    openBrowser: (url) => {
      authorize = new URL(url);
      const query = new URLSearchParams(answer(authorize));
      // Browsers ask for a favicon too; it must not end the wait.
      void fetch(`http://127.0.0.1:${port}/favicon.ico`).then(() =>
        fetch(`http://127.0.0.1:${port}/callback?${query}`),
      );
    },
  });
  return { authorize, port };
}

const withCode = (code: string) => (authorize: URL) => ({
  code,
  state: authorize.searchParams.get("state") ?? "",
});

describe("login", () => {
  it("should register, exchange the code and store the tokens", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    const { authorize, port } = await signInWith(context, withCode("code-1"));

    const redirect = `http://127.0.0.1:${port}/callback`;
    const resource = `${server.origin}/api/auth`;
    const scope = "openid profile email offline_access mcp";
    expect(JSON.parse(server.to("/register")[0]?.body ?? "")).toEqual({
      client_name: "agent-usage",
      application_type: "native",
      token_endpoint_auth_method: "none",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope,
      resources: [resource],
    });
    const query = Object.fromEntries(authorize.searchParams);
    expect(query).toMatchObject({
      response_type: "code",
      client_id: "registered",
      redirect_uri: redirect,
      scope,
      code_challenge_method: "S256",
      resource,
    });
    const [exchange] = server.to("/token");
    const form = Object.fromEntries(new URLSearchParams(exchange?.body));
    expect(form).toMatchObject({
      grant_type: "authorization_code",
      code: "code-1",
      redirect_uri: redirect,
      client_id: "registered",
      resource,
    });
    const proof = createHash("sha256").update(form.code_verifier ?? "");
    expect(proof.digest("base64url")).toBe(query.code_challenge);
    expect(exchange?.headers.origin).toBe(server.origin);

    const tokens = await storedTokens(context);
    expect(tokens).toMatchObject({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      clientId: "registered",
      email: "me@example.com",
    });
    // A minute early, so the token lasts through a run.
    const left = (tokens?.expiryUnix ?? 0) - nowSeconds();
    expect(Math.abs(left - 540)).toBeLessThan(5);
    expect(context.output.at(-1)).toBe(
      "Signed in as me@example.com. Ingest requires an admin account.",
    );
  });

  it("should register again when the server forgot the client", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    const path = clientIdPath(context.origin, context.env);
    write(path, "forgotten");
    await signInWith(context, withCode("c"));
    expect(readFileSync(path, "utf8")).toBe("registered\n");
  });

  it("should keep a client the server still knows", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    write(clientIdPath(context.origin, context.env), "registered");
    await signInWith(context, withCode("c"));
    expect(server.to("/register")).toEqual([]);
  });

  it("should use the endpoints the server advertises", async () => {
    let origin = "";
    const server = await oauthServer((request) => {
      if (request.path.endsWith("/openid-configuration")) {
        return json({ token_endpoint: `${origin}/custom/token` });
      }
      return request.path === "/custom/token"
        ? json({ access_token: "custom" })
        : undefined;
    });
    origin = server.origin;
    const context = fakeContext(origin);
    await signInWith(context, withCode("c"));
    expect((await storedTokens(context))?.accessToken).toBe("custom");
  });

  it("should store nothing when sign-in fails", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    await expect(
      signInWith(context, () => ({ code: "c", state: "wrong" })),
    ).rejects.toThrow("oauth state mismatch");
    await expect(
      signInWith(context, () => ({ error: "access_denied" })),
    ).rejects.toThrow("access_denied");
    expect(server.to("/token")).toEqual([]);
    expect(await storedTokens(context)).toBeNull();
  });

  it("should forget the client when its target is rejected", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    await expect(
      signInWith(context, () => ({
        error: "invalid_target",
        error_description: "unknown resource",
      })),
    ).rejects.toThrow(
      "invalid_target: unknown resource (cached client dropped — run: agent-usage auth login)",
    );
    expect(existsSync(clientIdPath(context.origin, context.env))).toBe(false);
  });

  it("should still sign in when the email cannot be read", async () => {
    const server = await oauthServer((request) =>
      request.path.endsWith("/userinfo") ? { status: 500 } : undefined,
    );
    const context = fakeContext(server.origin);
    await signInWith(context, withCode("c"));
    expect(context.output.at(-1)).toBe(
      "Signed in. Ingest requires an admin account.",
    );
  });

  it.each([
    [{ status: 400, body: "bad scope" }, "client registration 400: bad scope"],
    [json({}), "client registration: missing client_id"],
  ])("should say why registration failed: %j", async (reply, message) => {
    const server = await oauthServer((request) =>
      request.path.endsWith("/register") ? reply : undefined,
    );
    await expect(
      signInWith(fakeContext(server.origin), withCode("c")),
    ).rejects.toThrow(message);
  });

  it("should ask the Keychain before opening the browser", async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    context.keychain.ensureWritable = async () => {
      throw new Error("choose Always Allow");
    };
    let opened = false;
    await expect(
      login(context, {
        openBrowser: () => {
          opened = true;
        },
      }),
    ).rejects.toThrow("choose Always Allow");
    expect(opened).toBe(false);
  });

  it("should explain that another sign-in holds the port", async () => {
    const server = await oauthServer();
    const busy = await fakeServer(() => ({ status: 200 }));
    let opened = false;
    await expect(
      login(fakeContext(server.origin), {
        port: Number(new URL(busy.origin).port),
        openBrowser: () => {
          opened = true;
        },
      }),
    ).rejects.toThrow("is another login in progress?");
    expect(opened).toBe(false);
  });
});

it("should read the callback", () => {
  const read = (url: string) => readCallback({ url }, "s");
  expect(read("/callback?state=s&code=c")).toMatchObject({
    status: 200,
    code: "c",
  });
  expect(read("/callback?state=s")).toMatchObject({
    status: 400,
    error: "oauth missing code",
  });
  expect(read("/callback?code=c").error).toBe("oauth state mismatch");
  for (const url of ["/favicon.ico", "/callback-other?state=s&code=c", "//"]) {
    expect(read(url)).toEqual({ status: 404, message: "not found" });
  }
});

describe("bearerToken", () => {
  it("should reuse a token that has not expired", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    await signIn(context);
    expect(await bearerToken(context)).toBe("access");
    expect(server.requests).toEqual([]);
  });

  it("should refresh an expired token and save the new one", async () => {
    const server = await oauthServer();
    const context = fakeContext(server.origin);
    await signIn(context, { expiryUnix: nowSeconds() });
    expect(await bearerToken(context)).toBe("new-access");
    const form = new URLSearchParams(server.to("/token")[0]?.body);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh",
      client_id: "client",
      resource: `${server.origin}/api/auth`,
    });
    expect(await storedTokens(context)).toMatchObject({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      clientId: "client",
      email: "me@example.com",
    });
  });

  // The lock uses Darwin's O_EXLOCK. Its wait blocks the whole process, so both
  // runs need their own, apart from the server that answers them.
  it.runIf(process.platform === "darwin")(
    "should refresh once when two runs overlap",
    async () => {
      const overlap = Promise.withResolvers<void>();
      let refreshes = 0;
      const server = await oauthServer(async (request) => {
        if (!request.path.endsWith("/token")) return undefined;
        refreshes += 1;
        const access = `access-${refreshes}`;
        if (refreshes > 1) overlap.resolve();
        // Answers only once the other run waits, or has asked for a token too.
        await overlap.promise;
        return json({
          access_token: access,
          refresh_token: "new-refresh",
          expires_in: 600,
        });
      });
      const context = fakeContext(server.origin);
      await signIn(context, { expiryUnix: 0 });
      const source = (name: string) =>
        JSON.stringify(join(import.meta.dirname, name));
      const script = `
        import { createContext } from ${source("context.ts")};
        import { NO_KEYCHAIN } from ${source("keychain.ts")};
        import { bearerToken } from ${source("oauth.ts")};
        const env = ${JSON.stringify(context.env)};
        const context = createContext(env, undefined, NO_KEYCHAIN, console.log);
        console.log("token " + (await bearerToken(context)));
      `;
      const run = () =>
        new Promise<string | undefined>((resolve) => {
          const child = spawn(
            process.execPath,
            process.versions.bun
              ? ["-e", script]
              : ["--input-type=module", "-e", script],
            { stdio: ["ignore", "pipe", "inherit"] },
          );
          onTestFinished(() => void child.kill());
          let output = "";
          child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
            output += chunk;
            if (output.includes("Waiting for another")) overlap.resolve();
          });
          child.on("close", () => resolve(/^token (.*)$/m.exec(output)?.[1]));
        });
      expect(await Promise.all([run(), run()])).toEqual([
        "access-1",
        "access-1",
      ]);
      expect(refreshes).toBe(1);
      expect((await storedTokens(context))?.accessToken).toBe("access-1");
    },
  );

  it("should not use up the refresh token unless it can save the new one", async () => {
    const server = await oauthServer();
    const context = fakeContext(PRODUCTION_ORIGIN);
    await signIn(context, { expiryUnix: 0 });
    // Production's tokens, but this test's own server.
    context.origin = PRODUCTION_ORIGIN;
    context.keychain.ensureWritable = async () => {
      throw new Error("choose Always Allow");
    };
    await expect(bearerToken(context)).rejects.toThrow("choose Always Allow");
    expect(server.requests).toEqual([]);
    expect((await storedTokens(context))?.refreshToken).toBe("refresh");
  });

  it("should not send the refresh token on to another host", async () => {
    const other = await fakeServer(() => json({ access_token: "stolen" }));
    const server = await oauthServer((request) =>
      request.path.endsWith("/token")
        ? { status: 307, headers: { location: `${other.origin}/token` } }
        : undefined,
    );
    const context = fakeContext(server.origin);
    await signIn(context, { expiryUnix: 0 });
    await expect(bearerToken(context)).rejects.toThrow("token endpoint 307");
    expect(other.requests).toEqual([]);
  });

  it("should keep the refresh token when the server sends none", async () => {
    const server = await oauthServer((request) =>
      request.path.endsWith("/token") ? json({ access_token: "a" }) : undefined,
    );
    const context = fakeContext(server.origin);
    await signIn(context, { expiryUnix: 0 });
    await bearerToken(context);
    const tokens = await storedTokens(context);
    expect(tokens?.refreshToken).toBe("refresh");
    // An hour, less the minute's margin, when the server does not say.
    const left = (tokens?.expiryUnix ?? 0) - nowSeconds();
    expect(Math.abs(left - 3540)).toBeLessThan(5);
  });

  it.each([
    { status: 400, body: "invalid_grant" },
    json({ refresh_token: "only" }),
  ])("should keep the old tokens when a refresh fails: %j", async (reply) => {
    const server = await oauthServer((request) =>
      request.path.endsWith("/token") ? reply : undefined,
    );
    const context = fakeContext(server.origin);
    await signIn(context, { expiryUnix: 0 });
    await expect(bearerToken(context)).rejects.toThrow(
      /^token refresh failed \(.+\) — run: agent-usage auth login$/,
    );
    expect((await storedTokens(context))?.refreshToken).toBe("refresh");
  });

  it("should name the server chosen with --url", async () => {
    const context = fakeContext("http://unused", "https://blog.localhost/api");
    await expect(bearerToken(context)).rejects.toThrow(
      "not signed in — run: AGENT_USAGE_URL=https://blog.localhost agent-usage auth login",
    );
  });

  it("should ask for a sign-in when nothing can renew it", async () => {
    const context = fakeContext("http://127.0.0.1:1");
    await signIn(context, { expiryUnix: 0, refreshToken: "" });
    await expect(bearerToken(context)).rejects.toThrow("not signed in");
  });
});

it("should forget the tokens, client and ledger on logout", async () => {
  const context = fakeContext("https://blog.localhost");
  await signIn(context);
  const files = [
    clientIdPath(context.origin, context.env),
    ledgerPath(context.origin, context.env),
  ];
  for (const file of files) write(file, "x");
  await logout(context);
  expect(files.map((file) => existsSync(file))).toEqual([false, false]);
  await expect(status(context)).rejects.toThrow("not signed in");
  // Already signed out is not an error.
  await logout(context);
});

it("should report the stored sign-in", () => {
  const at = Math.floor(new Date(2026, 11, 25, 9, 5).getTime() / 1000);
  const report = (change: Parameters<typeof fakeTokens>[0], now = 1000) => {
    const { lines, signedIn } = statusReport("s", fakeTokens(change), now);
    return [signedIn, ...lines.slice(1)];
  };
  expect(statusReport("https://s", null, 0)).toEqual({
    lines: ["Server:        https://s", "Signed in:     no (no tokens stored)"],
    signedIn: false,
  });
  expect(report({ expiryUnix: at })).toEqual([
    true,
    "Signed in:     yes as me@example.com",
    "Access token:  valid until 25/12/2026 09:05",
    "Refresh token: stored",
  ]);
  expect(report({ expiryUnix: at, email: "" }, at)).toEqual([
    true,
    "Signed in:     yes",
    "Access token:  expired 25/12/2026 09:05",
    "Refresh token: stored",
  ]);
  expect(report({ accessToken: "", refreshToken: "" })).toEqual([
    false,
    "Signed in:     no (session expired as me@example.com)",
    "Access token:  none",
    "Refresh token: none",
  ]);
});
