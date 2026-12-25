import { type Command, optionsOf, ROOT, visible } from "./commands.ts";

interface Entry {
  /** For example `auth login`; empty for the root. */
  path: string;
  /** What can follow it, with a description. */
  words: [word: string, about: string][];
}

function entries(command: Command = ROOT, path = ""): Entry[] {
  const children = visible(command);
  return [
    {
      path,
      words: [
        ...children.map(({ name, about }): [string, string] => [name, about]),
        ...(command.argument?.choices ?? []).map((choice): [string, string] => [
          choice,
          "",
        ]),
        ...optionsOf(command).map(([name, { about }]): [string, string] => [
          `--${name}`,
          about,
        ]),
      ],
    },
    ...children.flatMap((child) =>
      entries(child, path ? `${path} ${child.name}` : child.name),
    ),
  ];
}

/** Quotes for sh, zsh and fish alike: no backslash or quote survives. */
function quote(value: string): string {
  return `'${value.replace(/[\\']/g, "")}'`;
}

export function completionScript(shell: string): string {
  if (shell === "bash") return bash();
  if (shell === "zsh") return zsh();
  return fish();
}

/** Options followed by a value, as a shell pattern: that value is no command. */
function valueOptions(): string {
  const names = (command: Command): string[] => [
    ...optionsOf(command)
      .filter(([, { value }]) => value)
      .map(([name]) => `--${name}`),
    ...visible(command).flatMap(names),
  ];
  return [...new Set(names(ROOT))].join("|");
}

function bash(): string {
  return `_agent_usage() {
  local cur=\${COMP_WORDS[COMP_CWORD]} path="" words="" i
  for ((i = 1; i < COMP_CWORD; i++)); do
    case \${COMP_WORDS[i]} in
      ${valueOptions()}) ((++i < COMP_CWORD)) || return ;;
      -*) ;;
      *) path+="\${path:+ }\${COMP_WORDS[i]}" ;;
    esac
  done
  case $path in
${entries()
  .map(
    ({ path, words }) =>
      `    ${quote(path)}) words=${quote(words.map(([word]) => word).join(" "))} ;;`,
  )
  .join("\n")}
  esac
  COMPREPLY=($(compgen -W "$words" -- "$cur"))
}
complete -F _agent_usage agent-usage`;
}

function zsh(): string {
  return `#compdef agent-usage
_agent-usage() {
  local line="" i
  local -a entries
  for ((i = 2; i < CURRENT; i++)); do
    case \${words[i]} in
      ${valueOptions()}) ((++i < CURRENT)) || return ;;
      -*) ;;
      *) line+="\${line:+ }\${words[i]}" ;;
    esac
  done
  case $line in
${entries()
  .map(
    ({ path, words }) =>
      `    ${quote(path)}) entries=(${words
        .map(([word, about]) =>
          quote(about ? `${word}:${about.replaceAll(":", " ")}` : word),
        )
        .join(" ")}) ;;`,
  )
  .join("\n")}
  esac
  _describe 'agent-usage' entries
}
if [ "$funcstack[1]" = "_agent-usage" ]; then
  _agent-usage "$@"
else
  compdef _agent-usage agent-usage
fi`;
}

function fish(): string {
  const lines = entries().flatMap(({ path, words }) => {
    const names = path ? path.split(" ") : [];
    const children = words
      .map(([word]) => word)
      .filter((word) => !word.startsWith("--"));
    // At this command, and not yet at one of its own subcommands.
    const condition = names.length
      ? [
          ...names.map((name) => `__fish_seen_subcommand_from ${name}`),
          ...(children.length
            ? [`not __fish_seen_subcommand_from ${children.join(" ")}`]
            : []),
        ].join("; and ")
      : "__fish_use_subcommand";
    return words.map(([word, about]) => {
      const what = word.startsWith("--")
        ? `-l ${word.slice(2)}${valueOptions().split("|").includes(word) ? " -r" : ""}`
        : `-a ${quote(word)}`;
      return `complete -c agent-usage -f -n ${quote(condition)} ${what}${about ? ` -d ${quote(about)}` : ""}`;
    });
  });
  return lines.join("\n");
}
