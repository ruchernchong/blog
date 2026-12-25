# `@workspace/cli`

The **macOS usage collector**, `agent-usage`: a TypeScript CLI compiled to one native app with Bun. It reads local agent
logs and POSTs daily rows to the ingest endpoint. It is not the AgentUsage app, which is a separate client. For install,
sign-in and the LaunchAgent, see **[macos/INSTALL.md](./macos/INSTALL.md)**.

```bash
pnpm --filter @workspace/cli test
pnpm --filter @workspace/cli compile   # needs Bun 1.5; runs the tests on Bun, then writes dist/agent-usage
pnpm --filter @workspace/cli compare   # compiles, then checks its rows against the installed collector
```

## Before changing what is counted

The server never lowers a stored total and adds up sessions, so a wrong count, date, session hash or owner is permanent.

- `src/golden.test.ts` holds every field to rows captured from v1.66.6. Only change them for a deliberate change.
- `compare` checks this Mac's real logs. It runs the installed collector, this build twice (once reading every log, once
  from its cache), then the installed one again, all as dry runs. A row that both installed runs agree on must match
  exactly; one that grew in between must land between them. An effort day that changed must equal one of the two, so run
  it again if only today's effort mismatches. `warnings` counts what could not be read, and so was not compared.
- A row is stored under its date, agent, provider, model, device and session. If any of these changes for usage already
  sent, it is stored a second time. `packages/usage/src/providers.ts` decides the provider, so renaming one there does this
  too.
- Claude repeats messages in copied sessions, such as forks. From 1 January 2027 (UTC) a repeat belongs to the session named
  in its `requestSessionId`. Earlier messages, and repeats without that field, belong to the first file read, so a new copy
  can still take them over and have them counted twice. Once this is released, never move that date. Every Mac must run a
  build with this rule before then, because updating later re-labels messages it has already sent.
- Dates follow the Mac's current timezone, so changing it moves some of the usage still in the logs to another day, and
  that usage is counted on both.

## How it works

- **Parsed logs are cached** in `~/Library/Caches/agent-usage/events.db`, so a run only reads files that changed since the
  last one, plus Grok's small summary files. A new build ignores what older builds cached. `--no-cache` skips it.
- **Lines without usage data are skipped** before parsing, and a line with a wrongly typed field is dropped.
- **`TZ` must be a timezone name.** JavaScript reads forms such as `SGT-8` or `+08` as UTC, which would put usage on the
  wrong day, so the collector stops instead.
- **Only rows the server says it took are recorded** in the ledger. A reply without `"ok": true`, or a redirect, is an
  error.
- **`src/keychain.ts` and `src/handover.ts` depend on macOS behaviour that no test here can check.** After changing either,
  try several updates in a row on a real Mac, with a throwaway Keychain item. Production's sign-in is refused from source.

## Building

- `bun build --compile --aot` and `--trim` are experimental in Bun 1.5, and only build for the Mac they run on. Releases
  need Apple silicon and macOS 13; `macos/install.sh` gives any other Mac v1.67.0. The Bun version is pinned in
  `agent-usage-build.yml`.
- `--compile-exec-argv=--use-system-ca` makes the app trust certificates from the Mac's trust store, which a local
  `https://*.localhost` server needs.
- Code uses `node:*` modules, so Vitest can run it on Node. Only `src/keychain-macos.ts` needs Bun.
- On macOS, Bun's SQLite cannot open a write-ahead-log database read-only once its `-wal` and `-shm` files are gone.
  `src/sqlite.ts` handles that. Vitest cannot catch a mistake there, but `bun test` on a Mac can.
- Tests must never reach the real Keychain, LaunchAgent or installed files. They use `src/test-context.ts` and pass
  recording stand-ins for anything that replaces, removes or unloads. Never import `src/keychain-macos.ts` in a test.
