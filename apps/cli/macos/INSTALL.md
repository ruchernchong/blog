# Install the agent-usage CLI (macOS LaunchAgent)

`agent-usage` (formerly `usage-ingest`) runs an every-15-minutes job: parse
local Claude / Codex / OpenCode / Cursor / Grok logs and POST daily rows to `https://ruchern.dev/api/usage/ingest`. Auth is OAuth (admin account).

## 1. Install and sign in

On a Mac with Apple silicon and macOS 13 or later, install the app from the
latest GitHub release of the monorepo. The script checks the SHA-256 before
installing:

```zsh
curl -fsSL https://github.com/ruchernchong/blog/releases/latest/download/install.sh | bash
```

On an Intel Mac, or an older macOS, the same command installs v1.67.0, the last
release that runs there. `agent-usage update` ends up on it too, so set
`AGENT_USAGE_NO_UPDATE_CHECK=1` to stop its update notice.

Pin a release with `AGENT_USAGE_VERSION=X.Y.Z` in front of `bash` (v1.51.0 or
later; earlier releases only ship the `usage-ingest` package). To read the
script first, download it (the release URL redirects, so keep `-L`):

```zsh
curl -fsSLo install.sh https://github.com/ruchernchong/blog/releases/latest/download/install.sh
bash install.sh
```

From a checkout, the same script builds from source instead. That needs
[Bun](https://bun.sh) 1.5 and a `pnpm install`:

```zsh
bash apps/cli/macos/install.sh
```

A build from a checkout reports version `0.0.0` and shows no update notice.
Release versions are stamped in by CI. Running `agent-usage update` replaces
it with the latest release binary.

Then sign in. Use the **installed** binary for login so Keychain access matches launchd.

```zsh
~/.local/bin/agent-usage auth login
```

The browser opens ruchern.dev. Sign in with the **admin** account (ingest
rejects non-admin OAuth). Tokens go in the login Keychain
(`dev.ruchern.agent-usage`). The cached OAuth client id, update check, and
refresh lock live in `~/.config/agent-usage/` (or `$XDG_CONFIG_HOME/agent-usage/`).
So does `device-id`, which names this Mac on every ingest: a hash of its
LocalHostName, saved on first use so a later rename keeps the same id. Rows
are also tagged with a hash of each agent session, so running the collector on
several Macs counts all of their work, while sessions copied from one Mac to
another (e.g. by Migration Assistant) count once.
`agent-usage auth status` shows the server, the
access token expiry, and whether a refresh token is stored, without a network
call; it exits non-zero when signed out.

## 2. Prove one POST

```zsh
~/.local/bin/agent-usage run
```

`run` is what the LaunchAgent calls every 15 minutes: an `ingest` between
timestamped `=== … start` and `=== … end exit=… duration=…s` lines in the log.

If there are no local log rows it prints `Nothing to ingest.` and does not POST.
It sends only rows that changed since the server last acknowledged them (kept in
`~/.config/agent-usage/sent.json`); when nothing changed it prints
`No changes since the last ingest.` and does not POST. Everything is sent on the
first run, at least once a day, and with `ingest --full`.
Otherwise check `/usage`. Costs may show N.A. until the server model-registry
workflow finishes. Then:

```zsh
launchctl kickstart -k "gui/$(id -u)/dev.ruchern.agent-usage"
```

Turn **off** Blog Usage Sync in the AgentUsage app (Settings), a separate client
from this CLI.

## 3. Logs

```zsh
tail -f ~/Library/Logs/agent-usage.log
launchctl print "gui/$(id -u)/dev.ruchern.agent-usage"
```

To update, run `agent-usage update` (`--check` only reports the current and
latest versions). It downloads the latest release package and its `.sha256`,
aborts on a checksum mismatch, checks that the new version starts, swaps it in by
rename, and then runs the package's own `install.sh` to refresh the plist and
LaunchAgent. It does not need a new sign-in.

macOS does ask once when the new version did not come from `agent-usage update`
(the `curl` line, or `install.sh` in a checkout), and on the first update from
v1.67.0 or earlier. Run `agent-usage auth status` afterwards, type your login
password and choose **Always Allow**. With a plain "Allow" the collector stops
with an error when it next has to renew the sign-in.

The collector checks GitHub for a newer release at most once a day and prints
`Run: agent-usage update` when one exists. The check only runs in an interactive
terminal (never from the LaunchAgent), never after `completions`, `measure --json`,
`run`, `uninstall` or `update`; set `AGENT_USAGE_NO_UPDATE_CHECK=1` to turn it off.

## Commands

```zsh
agent-usage measure [--json] [--no-cache]     # stats table, or JSON only
agent-usage ingest [--dry-run] [--url <URL>] [--full] [--no-cache]
agent-usage run                               # what the LaunchAgent runs
agent-usage auth login | logout | status
agent-usage update [--check]                  # install the latest release
agent-usage uninstall [--yes]                 # remove the LaunchAgent and binary
agent-usage completions zsh > "${fpath[1]}/_agent-usage"   # or bash, fish
```

`--url` wins over `AGENT_USAGE_URL` and `--dry-run` over `AGENT_USAGE_DRY_RUN`.
`auth login`, `logout` and `status` have no `--url`: they pick the server from
`AGENT_USAGE_URL`. To sign in to the server an `ingest --url` run uses, run
`AGENT_USAGE_URL=<origin> agent-usage auth login`; the not-signed-in error
prints that command.
`login` and `logout` still work on their own as aliases of `auth login` and
`auth logout`.

## Upgrading from usage-ingest

Remove the old LaunchAgent and files, then run the install:

```zsh
launchctl bootout gui/$(id -u)/dev.ruchern.usage-ingest
rm -f ~/Library/LaunchAgents/dev.ruchern.usage-ingest.plist \
  ~/.local/bin/usage-ingest ~/.local/bin/usage-ingest-run
```

On its first run the new binary moves the Keychain tokens from
`dev.ruchern.usage-ingest` to `dev.ruchern.agent-usage` and moves the cached
client id from `~/.config/ruchern/` to `~/.config/agent-usage/` (removing the old
directory once empty), so there is no need to sign in again. macOS may ask once to let
`agent-usage` read the old Keychain item. The old
`~/Library/Logs/ruchern-usage-ingest.log` is left in place.

Environment variables moved to `AGENT_USAGE_*` (`AGENT_USAGE_URL`,
`AGENT_USAGE_DRY_RUN`, `AGENT_USAGE_NO_UPDATE_CHECK`, `AGENT_USAGE_VERSION`).
All but `AGENT_USAGE_VERSION` fall back to their legacy `USAGE_INGEST_*` name
when unset.

## 4. Uninstall

```zsh
agent-usage auth logout   # optional: also remove the Keychain sign-in
agent-usage uninstall
```

`uninstall` lists what it removes and asks before going ahead (`--yes` skips
the prompt). It unloads the LaunchAgent and deletes its plist and the binary.
Your Keychain sign-in, `~/.config/agent-usage`, `~/Library/Caches/agent-usage`
and `~/Library/Logs/agent-usage.log` are kept, so a reinstall picks up where it left
off; delete them by hand to remove everything.

## Releasing

Nothing to do by hand. Whenever semantic-release publishes `vX.Y.Z` from
`main`, `ci.yml` runs `agent-usage-build.yml`, which compiles the app and attaches
`agent-usage-macos.tar.gz` plus its `.sha256` to that release, along with
`install.sh`. The release stays a draft until its files are attached.
