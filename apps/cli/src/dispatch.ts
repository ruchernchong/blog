import type { Invocation } from "./commands.ts";
import type { Context } from "./context.ts";
import type { IngestOptions } from "./ingest.ts";

/** What each command does, passed in so tests can check the wiring alone. */
export interface Actions {
  measure: (
    context: Context,
    options: { json: boolean; useCache: boolean },
  ) => Promise<void>;
  ingest: (
    context: Context,
    options: IngestOptions & { useCache: boolean },
  ) => Promise<void>;
  /** Returns the exit code. */
  run: (context: Context) => Promise<number>;
  login: (context: Context) => Promise<void>;
  logout: (context: Context) => Promise<void>;
  status: (context: Context) => Promise<void>;
  importSignIn: (context: Context) => Promise<void>;
  update: (context: Context, options: { check: boolean }) => Promise<void>;
  uninstall: (context: Context, options: { yes: boolean }) => Promise<void>;
  completions: (context: Context, shell: string) => Promise<void>;
}

/** Runs the command that was asked for, and returns its exit code. */
export async function dispatch(
  { path, values, argument }: Pick<Invocation, "path" | "values" | "argument">,
  context: Context,
  actions: Actions,
): Promise<number> {
  const has = (name: string) => values[name] === true;
  const useCache = !has("no-cache");
  switch (path) {
    case "measure":
      await actions.measure(context, { json: has("json"), useCache });
      return 0;
    case "ingest":
      await actions.ingest(context, {
        // Left unset, the environment decides.
        dryRun: has("dry-run") || undefined,
        full: has("full"),
        useCache,
      });
      return 0;
    case "run":
      return await actions.run(context);
    case "auth login":
    case "login":
      await actions.login(context);
      return 0;
    case "auth logout":
    case "logout":
      await actions.logout(context);
      return 0;
    case "auth status":
      await actions.status(context);
      return 0;
    case "auth import":
      await actions.importSignIn(context);
      return 0;
    case "update":
      await actions.update(context, { check: has("check") });
      return 0;
    case "uninstall":
      await actions.uninstall(context, { yes: has("yes") });
      return 0;
    case "completions":
      await actions.completions(context, argument ?? "");
      return 0;
    default:
      throw new Error(`no such command: ${path}`);
  }
}
