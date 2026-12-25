import { describe, expect, it } from "vitest";
import { createKeychain, type Secrets } from "./keychain.ts";

type Answer = "Deny" | "Allow" | "Always Allow";

/**
 * A Keychain with the rules measured on macOS 27: an item belongs to the build
 * that made it, "Allow" is good for one read, "Always Allow" lasts, overwriting
 * without lasting access succeeds but leaves the item unreadable to every build,
 * and only an app with the file name that saved it can delete.
 */
function macos() {
  let item:
    | {
        value: string;
        owner: string;
        file: string;
        allowed: Set<string>;
        lost: boolean;
      }
    | undefined;
  const prompts: string[] = [];
  const answers: Answer[] = [];
  let quiet = false;
  const canRead = (build: string) =>
    item !== undefined &&
    !item.lost &&
    (item.owner === build || item.allowed.has(build));

  const secretsFor = (build: string, file: string): Secrets => ({
    async get() {
      if (!item) return null;
      if (canRead(build)) return item.value;
      if (quiet) throw new Error("-25293");
      prompts.push(build);
      const answer = answers.shift() ?? "Deny";
      if (answer === "Deny") throw new Error("-128");
      if (answer === "Always Allow") {
        item.allowed.add(build);
        item.lost = false;
      }
      return item.value;
    },
    async set({ value }) {
      if (!item) {
        item = {
          value,
          owner: build,
          file,
          allowed: new Set(),
          lost: false,
        };
        return;
      }
      if (!canRead(build)) item.lost = true;
      item.value = value;
    },
    async delete() {
      if (!item) return false;
      if (item.file !== file) throw new Error("-25244");
      item = undefined;
      return true;
    },
  });
  return {
    prompts,
    answer: (...next: Answer[]) => answers.push(...next),
    isLost: () => item?.lost ?? false,
    value: () => item?.value,
    build: (name: string, file = "agent-usage") => {
      const keychain = createKeychain(secretsFor(name, file), async (read) => {
        quiet = true;
        try {
          return await read();
        } finally {
          quiet = false;
        }
      });
      return {
        get: () => keychain.get("s", "a"),
        set: (value: string) => keychain.set("s", "a", value),
        ensureWritable: () => keychain.ensureWritable("s", "a"),
        delete: () => keychain.delete("s", "a"),
      };
    },
  };
}

describe("createKeychain", () => {
  it("should never ask about an item this build made", async () => {
    const mac = macos();
    const app = mac.build("new");
    await app.ensureWritable();
    await app.set("one");
    await app.set("two");
    expect([await app.get(), mac.prompts]).toEqual(["two", []]);
    await app.delete();
    expect(await app.get()).toBeNull();
  });

  it("should ask once for lasting access to another build's item", async () => {
    const mac = macos();
    await mac.build("old").set("tokens");
    const app = mac.build("new");
    mac.answer("Always Allow");
    await app.set("refreshed");
    await app.set("again");
    expect([await app.get(), mac.prompts]).toEqual(["again", ["new"]]);
  });

  it("should change nothing without lasting access", async () => {
    for (const answer of ["Allow", "Deny"] as const) {
      const mac = macos();
      const old = mac.build("old");
      await old.set("tokens");
      mac.answer(answer);
      await expect(mac.build("new").set("lost")).rejects.toThrow();
      expect([mac.isLost(), mac.value()]).toEqual([false, "tokens"]);
      expect(await old.get()).toBe("tokens");
    }
  });

  it("should say what to do after a plain Allow", async () => {
    const mac = macos();
    await mac.build("old").set("tokens");
    mac.answer("Allow");
    await expect(mac.build("new").ensureWritable()).rejects.toThrow(
      /choose Always Allow.*delete "s" in Keychain Access/,
    );
  });

  it("should delete another build's item only under its file name", async () => {
    const mac = macos();
    await mac.build("old").set("tokens");
    await expect(mac.build("new", ".staged").delete()).rejects.toThrow(
      "-25244",
    );
    expect(mac.value()).toBe("tokens");
    await mac.build("new").delete();
    expect(mac.value()).toBeUndefined();
  });

  it("should notice a save that did not take", async () => {
    const keychain = createKeychain(
      {
        get: async () => "old",
        set: async () => {},
        delete: async () => true,
      },
      (read) => read(),
    );
    await expect(keychain.set("s", "a", "new")).rejects.toThrow(
      "did not keep the sign-in",
    );
  });
});
