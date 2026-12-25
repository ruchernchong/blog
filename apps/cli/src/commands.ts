import { parseArgs } from "node:util";
import { errorMessage } from "./usage-event.ts";

export interface Option {
  about: string;
  /** Names the option's value; without it the option is a switch. */
  value?: string;
  short?: string;
}

export interface Command {
  name: string;
  about: string;
  options?: Record<string, Option>;
  /** The one argument it takes, and what that may be. */
  argument?: { name: string; choices: readonly string[] };
  commands?: readonly Command[];
  /** Works, but is left out of help and completions. */
  hidden?: boolean;
}

const NO_CACHE_OPTION: Option = {
  about: "Read every log file, not only those that changed",
};

/** Drives argument parsing, help and shell completions, so they always agree. */
export const ROOT: Command = {
  name: "agent-usage",
  about:
    "Collects local AI agent usage (Claude, Codex, OpenCode, Cursor, Grok) and ingests daily rows into ruchern.dev",
  commands: [
    {
      name: "measure",
      about: "Parse local agent logs and print per-agent stats",
      options: {
        json: { about: "Print only the JSON stats" },
        "no-cache": NO_CACHE_OPTION,
      },
    },
    {
      name: "ingest",
      about: "POST daily rows to the ingest endpoint",
      options: {
        "dry-run": {
          about:
            "Print the payload instead of POSTing it [env: AGENT_USAGE_DRY_RUN]",
        },
        url: {
          value: "URL",
          about:
            "Ingest endpoint [env: AGENT_USAGE_URL] [default: https://ruchern.dev/api/usage/ingest]",
        },
        full: {
          about: "Send every row, not only those changed since the last ingest",
        },
        "no-cache": NO_CACHE_OPTION,
      },
    },
    {
      name: "run",
      about:
        "Ingest between timestamped start and end lines (what the LaunchAgent runs)",
    },
    {
      name: "auth",
      about: "Sign in, sign out, or check the stored sign-in",
      commands: [
        {
          name: "login",
          about: "Sign in with the browser and store the tokens",
        },
        { name: "logout", about: "Remove the stored tokens" },
        {
          name: "status",
          about: "Show the stored sign-in for the server (no network)",
        },
        {
          name: "import",
          about:
            "Save a sign-in passed on by an older version during an update",
          hidden: true,
        },
      ],
    },
    {
      name: "update",
      about: "Update to the latest release",
      options: {
        check: { about: "Only report the current and latest versions" },
      },
    },
    {
      name: "uninstall",
      about:
        "Remove the LaunchAgent and binary (keeps your sign-in, config and log)",
      options: { yes: { short: "y", about: "Do not ask for confirmation" } },
    },
    {
      name: "completions",
      about: "Print a shell completion script",
      argument: { name: "shell", choices: ["zsh", "bash", "fish"] },
    },
    { name: "login", about: "Alias for `auth login`", hidden: true },
    { name: "logout", about: "Alias for `auth logout`", hidden: true },
  ],
};

export class UsageError extends Error {
  readonly command: Command;
  readonly path: string;

  constructor(message: string, command: Command, path: string) {
    super(message);
    this.command = command;
    this.path = path;
  }
}

export interface Invocation {
  command: Command;
  /** For example `auth login`; empty for the root. */
  path: string;
  values: Record<string, string | boolean | undefined>;
  argument: string | undefined;
}

/** Finds the command and reads its options, or throws a {@link UsageError}. */
export function parseCommand(args: readonly string[]): Invocation {
  let command = ROOT;
  const names: string[] = [];
  let rest = [...args];
  while (command.commands) {
    const [first] = rest;
    if (first === undefined || first.startsWith("-")) break;
    // `help ingest` is `ingest --help`.
    if (first === "help") {
      return parseCommand([...names, ...rest.slice(1), "--help"]);
    }
    const next: Command | undefined = command.commands.find(
      ({ name }) => name === first,
    );
    if (!next) {
      throw new UsageError(
        `unrecognised command '${first}'`,
        command,
        names.join(" "),
      );
    }
    command = next;
    names.push(first);
    rest = rest.slice(1);
  }
  const path = names.join(" ");
  const fail = (message: string) => new UsageError(message, command, path);

  // "help" is on every command; "version" only at the top.
  const options: Record<
    string,
    { type: "string" | "boolean"; short?: string }
  > = { help: { type: "boolean", short: "h" } };
  if (command === ROOT) options.version = { type: "boolean", short: "v" };
  for (const [name, { value, short }] of Object.entries(
    command.options ?? {},
  )) {
    options[name] = { type: value ? "string" : "boolean" };
    if (short) options[name].short = short;
  }
  let parsed: {
    values: Record<string, unknown>;
    positionals: string[];
  };
  try {
    parsed = parseArgs({
      args: rest.map((arg) =>
        command === ROOT && arg === "-V" ? "--version" : arg,
      ),
      options,
      allowPositionals: true,
    });
  } catch (error) {
    // Only the first sentence: the rest suggests "--" escapes nobody needs here.
    throw fail(errorMessage(error).split(". ")[0] ?? "");
  }
  const values = parsed.values as Invocation["values"];
  const [argument, extra] = parsed.positionals;
  if (values.help || values.version) {
    return { command, path, values, argument };
  }
  if (command.commands) throw fail("a command is required");
  if (values.url === "") throw fail("--url needs a value");
  const { argument: spec } = command;
  const unexpected = spec ? extra : argument;
  if (unexpected !== undefined) {
    throw fail(`unexpected argument '${unexpected}'`);
  }
  if (spec && !spec.choices.includes(argument ?? "")) {
    throw fail(`<${spec.name}> must be one of: ${spec.choices.join(", ")}`);
  }
  return { command, path, values, argument };
}

/** The visible subcommands of a command. */
export function visible(command: Command): readonly Command[] {
  return (command.commands ?? []).filter(({ hidden }) => !hidden);
}

/** Every option of a command, with the ones all commands share. */
export function optionsOf(command: Command): [string, Option][] {
  return [
    ...Object.entries(command.options ?? {}),
    ["help", { short: "h", about: "Print help" }],
    ...(command === ROOT
      ? [
          ["version", { short: "v", about: "Print version" }] as [
            string,
            Option,
          ],
        ]
      : []),
  ];
}

export function helpFor(command: Command, path: string): string {
  const { argument } = command;
  const usage = [
    ROOT.name,
    path,
    command.options ? "[OPTIONS]" : "",
    argument ? `<${argument.choices.join("|")}>` : "",
    command.commands ? "<COMMAND>" : "",
  ].filter(Boolean);
  const commands = visible(command).map(
    ({ name, about }) => [name, about] as const,
  );
  const options = optionsOf(command).map(
    ([name, { about, value, short }]) =>
      [
        `${short ? `-${short}, ` : "    "}--${name}${value ? ` <${value}>` : ""}`,
        about,
      ] as const,
  );
  const width = Math.max(
    ...[...commands, ...options].map(([left]) => left.length),
  );
  const section = (
    title: string,
    lines: readonly (readonly [string, string])[],
  ) =>
    lines.length === 0
      ? []
      : [
          "",
          `${title}:`,
          ...lines.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`),
        ];
  return [
    command.about,
    "",
    `Usage: ${usage.join(" ")}`,
    ...section("Commands", commands),
    ...section("Options", options),
  ].join("\n");
}
