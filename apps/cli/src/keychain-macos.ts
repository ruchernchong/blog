import { dlopen } from "bun:ffi";
import { secrets } from "bun";
import { createKeychain, type Keychain } from "./keychain.ts";

/**
 * Keychain Services can turn its own prompts off for this process. A read that
 * would have asked then fails straight away.
 */
const setPromptsAllowed = (allowed: boolean): void => {
  const { symbols, close } = dlopen(
    "/System/Library/Frameworks/Security.framework/Security",
    {
      SecKeychainSetUserInteractionAllowed: { args: ["u8"], returns: "i32" },
    },
  );
  const status = symbols.SecKeychainSetUserInteractionAllowed(allowed ? 1 : 0);
  close();
  if (status !== 0) throw new Error(`Keychain Services error ${status}`);
};

/** The real login Keychain. Only `main.ts` may import this, never a test. */
export function macosKeychain(): Keychain {
  return createKeychain(secrets, async (read) => {
    setPromptsAllowed(false);
    try {
      return await read();
    } finally {
      setPromptsAllowed(true);
    }
  });
}
