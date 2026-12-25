/** The login Keychain, reduced to what the collector needs. */
export interface Keychain {
  /** May make macOS ask for permission. */
  get(service: string, account: string): Promise<string | null>;
  /**
   * Fails unless this build may save the item, now and on later runs. Call it
   * before anything that cannot be undone if the save then fails.
   */
  ensureWritable(service: string, account: string): Promise<void>;
  set(service: string, account: string, value: string): Promise<void>;
  /** Fails when macOS refuses. */
  delete(service: string, account: string): Promise<void>;
}

/** For runs from source, which must not use production's sign-in. */
export const NO_KEYCHAIN: Keychain = (() => {
  const refuse = () =>
    Promise.reject(
      new Error(
        "production's sign-in needs the compiled app; run it, or set AGENT_USAGE_URL to a local server",
      ),
    );
  return { get: refuse, ensureWritable: refuse, set: refuse, delete: refuse };
})();

export interface SecretItem {
  service: string;
  name: string;
}

/** The part of `Bun.secrets` used here. */
export interface Secrets {
  get(item: SecretItem): Promise<string | null>;
  set(item: SecretItem & { value: string }): Promise<void>;
  delete(item: SecretItem): Promise<boolean>;
}

/**
 * Never overwrites an item this build cannot already read silently: macOS reports
 * success for that, but nobody can read the item afterwards.
 *
 * `withoutPrompts` runs a read that fails where macOS would have asked.
 */
export function createKeychain(
  secrets: Secrets,
  withoutPrompts: <T>(read: () => Promise<T>) => Promise<T>,
): Keychain {
  const readSilently = (item: SecretItem) =>
    withoutPrompts(() => secrets.get(item));

  const ensureWritable = async (service: string, account: string) => {
    const item = { service, name: account };
    try {
      await readSilently(item);
      return;
    } catch {
      // Not allowed yet, so let macOS ask.
    }
    await secrets.get(item);
    try {
      await readSilently(item);
    } catch {
      throw new Error(
        `macOS has not given lasting access to the sign-in. Run this again and choose Always Allow. ` +
          `If it does not ask, delete "${service}" in Keychain Access and sign in again`,
      );
    }
  };

  return {
    get: (service, account) => secrets.get({ service, name: account }),
    ensureWritable,
    async set(service, account, value) {
      await ensureWritable(service, account);
      const item = { service, name: account };
      await secrets.set({ ...item, value });
      if ((await readSilently(item)) !== value) {
        throw new Error("the Keychain did not keep the sign-in");
      }
    },
    async delete(service, account) {
      await secrets.delete({ service, name: account });
    },
  };
}
