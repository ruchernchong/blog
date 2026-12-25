// Only what `keychain-macos.ts` uses, so the rest of the code stays on Node's types.
declare module "bun" {
  export const secrets: import("./keychain.ts").Secrets;
}

declare module "bun:ffi" {
  export function dlopen<Name extends string>(
    path: string,
    symbols: Record<Name, { args: string[]; returns: string }>,
  ): {
    symbols: Record<Name, (...args: number[]) => number>;
    close: () => void;
  };
}
