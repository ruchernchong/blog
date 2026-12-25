import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configDir, PRODUCTION_ORIGIN } from "./config.ts";
import { importSignIn, swapAndHandOver } from "./handover.ts";
import { bearerToken } from "./oauth.ts";
import {
  fakeContext,
  fakeKeychain,
  fakeTokens,
  signIn,
} from "./test-context.ts";
import {
  ACCOUNT,
  deleteTokens,
  LEGACY_SERVICE,
  parseTokens,
  SERVICE,
  serialiseTokens,
  storedTokens,
} from "./tokens.ts";

const current = `${SERVICE}/${ACCOUNT}`;
const legacy = `${LEGACY_SERVICE}/${ACCOUNT}`;

describe("tokens", () => {
  it("should keep the format that earlier versions saved", () => {
    const saved =
      '{"access_token":"a","refresh_token":"r","expiry_unix":123,"client_id":"c","email":"e@example.com"}';
    expect(serialiseTokens(parseTokens(saved))).toBe(saved);
    // An empty refresh token and email are left out.
    const bare = '{"access_token":"a","expiry_unix":1,"client_id":"c"}';
    expect(serialiseTokens(parseTokens(bare))).toBe(bare);
  });

  it("should keep production's tokens in the Keychain only", async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    await signIn(context);
    expect([...context.keychain.items.keys()]).toEqual([current]);
    expect(readdirSync(configDir(context.env))).toEqual(["device-id"]);
    expect((await storedTokens(context))?.accessToken).toBe("access");
  });

  it("should keep another server's tokens in a private file", async () => {
    const context = fakeContext("https://blog.localhost");
    await signIn(context);
    expect(context.keychain.items.size).toBe(0);
    const path = join(
      configDir(context.env),
      "dev.ruchern.agent-usage.oauth-tokens@blog.localhost.json",
    );
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(parseTokens(readFileSync(path, "utf8")).refreshToken).toBe(
      "refresh",
    );
    await deleteTokens(context);
    expect(await storedTokens(context)).toBeNull();
  });

  it("should move an item saved before the rename", async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    const { items } = context.keychain;
    items.set(legacy, serialiseTokens(fakeTokens({ accessToken: "legacy" })));
    expect((await storedTokens(context))?.accessToken).toBe("legacy");
    expect([...items.keys()]).toEqual([current]);
  });

  it("should prefer the current item and delete both", async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    const { items } = context.keychain;
    await signIn(context);
    items.set(legacy, serialiseTokens(fakeTokens({ accessToken: "legacy" })));
    expect((await storedTokens(context))?.accessToken).toBe("access");
    await deleteTokens(context);
    expect(items.size).toBe(0);
  });

  it("should empty an item that macOS will not delete", async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    await signIn(context);
    context.keychain.delete = async () => {
      throw new Error("-25244");
    };
    await deleteTokens(context);
    expect(context.keychain.items.get(current)).toBe("{}");
    await expect(bearerToken(context)).rejects.toThrow("not signed in");
  });
});

describe("swapAndHandOver", () => {
  /** A signed-in context, and a swap and import that only record their order. */
  const signedIn = async () => {
    const context = fakeContext(PRODUCTION_ORIGIN);
    await signIn(context);
    const { items } = context.keychain;
    const steps: string[] = [];
    const item = () => (items.has(current) ? "saved" : "gone");
    return {
      context,
      steps,
      tokens: items.get(current) ?? "",
      swap: {
        apply: () => void steps.push(`apply, item ${item()}`),
        undo: () => void steps.push(`undo, item ${item()}`),
      },
      importInto: (works: boolean) => (executable: string, piped: string) => {
        steps.push(`import into ${executable}`);
        if (works) items.set(current, piped);
        return works;
      },
    };
  };

  it("should take the item out, swap, then import at the final path", async () => {
    const { context, steps, swap, tokens, importInto } = await signedIn();
    await swapAndHandOver(context, "/app", swap, importInto(true));
    expect(steps).toEqual(["apply, item gone", "import into /app"]);
    expect(context.keychain.items.get(current)).toBe(tokens);
    expect(context.output).toEqual([
      "Passing your sign-in to the new version…",
    ]);
  });

  it("should put the item back from the old binary when importing fails", async () => {
    const failures = [
      () => false,
      () => {
        throw new Error("cannot start");
      },
    ];
    for (const fail of failures) {
      const { context, steps, swap, tokens } = await signedIn();
      await swapAndHandOver(context, "/app", swap, fail);
      // Saved between the undo and the second apply, by the old binary.
      expect(steps).toEqual([
        "apply, item gone",
        "undo, item gone",
        "apply, item saved",
      ]);
      expect(context.keychain.items.get(current)).toBe(tokens);
      expect(context.output.at(-1)).toContain("macOS may ask once");
    }
  });

  it("should only swap when macOS refuses to delete the item", async () => {
    const { context, steps, swap, importInto } = await signedIn();
    context.keychain.delete = async () => {
      throw new Error("-25244");
    };
    await swapAndHandOver(context, "/app", swap, importInto(true));
    expect(steps).toEqual(["apply, item saved"]);
    expect(context.output.at(-1)).toContain("macOS may ask once");
  });

  it("should admit it when the sign-in is lost", async () => {
    const { context, swap, importInto } = await signedIn();
    context.keychain.set = async () => {
      throw new Error("denied");
    };
    await swapAndHandOver(context, "/app", swap, importInto(false));
    expect(context.output.at(-1)).toBe(
      "The sign-in could not be kept. Run: agent-usage auth login",
    );
  });

  it("should fail, but keep the sign-in, when it cannot swap", async () => {
    const { context, tokens, importInto } = await signedIn();
    const swap = {
      apply: () => {
        throw new Error("disk full");
      },
      undo: () => {},
    };
    await expect(
      swapAndHandOver(context, "/app", swap, importInto(true)),
    ).rejects.toThrow("disk full");
    expect(context.keychain.items.get(current)).toBe(tokens);
  });

  it("should still swap when the lock cannot be opened", async () => {
    const { context, steps, swap, importInto } = await signedIn();
    mkdirSync(join(configDir(context.env), "tokens.lock"));
    await swapAndHandOver(context, "/app", swap, importInto(true));
    expect(steps).toEqual(["apply, item saved"]);
    expect(context.output).toEqual([
      "macOS may ask once to let the new version read your sign-in.",
    ]);
  });

  it("should only swap when signed out", async () => {
    const { swap, steps, importInto } = await signedIn();
    const context = fakeContext(PRODUCTION_ORIGIN);
    await swapAndHandOver(context, "/app", swap, importInto(true));
    expect([steps.length, context.output]).toEqual([1, []]);
  });

  it("should still be cancellable while it waits for the Keychain", async () => {
    const { context, swap, importInto } = await signedIn();
    const listeners = () => process.listenerCount("SIGINT");
    const before = listeners();
    const { get } = context.keychain;
    let waiting = -1;
    context.keychain.get = (service, account) => {
      waiting = listeners() - before;
      return get(service, account);
    };
    await swapAndHandOver(context, "/app", swap, importInto(true));
    expect(waiting).toBe(0);
  });

  it("should hold back signals only while it runs", async () => {
    const { context, swap } = await signedIn();
    const listeners = () => process.listenerCount("SIGINT");
    const before = listeners();
    let during = 0;
    await swapAndHandOver(context, "/app", swap, () => {
      during = listeners();
      return true;
    });
    expect([during - before, listeners() - before]).toEqual([1, 0]);
  });

  it("should import only a real sign-in", async () => {
    const keychain = fakeKeychain();
    for (const bad of ["", "nope", "{}", "[]"]) {
      await expect(importSignIn(keychain, bad)).rejects.toThrow();
    }
    expect(keychain.items.size).toBe(0);
    const tokens = serialiseTokens(fakeTokens());
    await importSignIn(keychain, tokens);
    expect(keychain.items.get(current)).toBe(tokens);
  });
});
