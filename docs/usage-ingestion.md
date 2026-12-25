---
title: Token Usage Ingestion
description: Endpoint contract and operator workflow for importing local agent token usage into ruchern.dev.
---

The token usage ingestion workflow parses local coding-agent logs, prices the token usage, folds events into daily aggregates, and writes those aggregates into the `token_usage` table. The collector also sends session-level effort aggregates into `token_effort_usage` in the same requests.

Parsing happens locally because agent logs live on the machine that ran the agents. Production writes happen through the deployed API route, so the production `DATABASE_URL` never has to be present on a local machine.

## Endpoint

```txt
POST /api/usage/ingest
```

The endpoint is implemented in the web app and upserts rows into whichever database that deployment is configured to use.

```txt
apps/web/src/app/api/usage/ingest/route.ts
```

## Authentication

Requests must send `Authorization: Bearer <access_token>`, where the token is an OAuth access token issued by this site's OAuth provider to a user whose role is `admin`. `agent-usage auth login` obtains one.

Better Auth sessions and any other bearer are rejected.

## Request Body

The body must match `UsageIngestPayload` from `@workspace/usage/ingest`. Field names are **camelCase** (matching AgentUsage Codable and the token-row wire style).

```json
{
  "device": "<hashed device id>",
  "rows": [
    {
      "date": "2026-06-02",
      "agent": "claude",
      "provider": "anthropic",
      "model": "claude-sonnet-4-5",
      "session": "<hashed session id>",
      "inputTokens": 1200,
      "outputTokens": 420,
      "cacheReadTokens": 3000,
      "cacheWriteTokens": 250,
      "reasoningTokens": 0,
      "totalTokens": 5870,
      "costUsd": "0.012345",
      "messages": 3
    }
  ],
  "effortRows": [
    {
      "date": "2026-06-02",
      "agent": "claude",
      "levels": [{ "level": "high", "sessionCount": 2 }],
      "classifiedSessionCount": 2,
      "unclassifiedSessionCount": 1
    }
  ],
  "effortSnapshotComplete": true
}
```

`effortRows` and `effortSnapshotComplete` are optional (default `[]` / `false`) for older clients. Token `rows` remain required — effort-only POSTs are rejected (`400`).

`device` names the sending machine and applies to every row in the request. It is optional (at most 64 characters); older clients send none and it is stored as `null`.

## Row Contract

Each row represents one daily aggregate for a specific `(date, agent, provider, model, session)` tuple from the sending device.

| Field | Type | Notes |
| --- | --- | --- |
| `date` | `YYYY-MM-DD` string | Local calendar date for the aggregate. |
| `agent` | string | Coding tool that produced the logs, such as `claude`, `codex`, or `opencode`. |
| `provider` | string | Inference provider that billed the usage, such as `anthropic`, `openai`, or `fireworks-ai`. |
| `model` | string | Model identifier from the source log. |
| `session` | string or `null` | Hashed session id, at most 64 characters. Optional; older clients send none. A message must keep the same session on every send, or it is counted twice (see [Copied sessions](#copied-sessions)). |
| `inputTokens` | non-negative integer | Input token count. |
| `outputTokens` | non-negative integer | Output token count. |
| `cacheReadTokens` | non-negative integer | Cache-read input token count. |
| `cacheWriteTokens` | non-negative integer | Cache-write input token count. |
| `reasoningTokens` | non-negative integer | Reasoning output token count. |
| `totalTokens` | non-negative integer | Sum used by the usage page for token totals. |
| `costUsd` | decimal string or `null` | Fixed-point USD cost. `null` means the model could not be priced, not a real `$0`. |
| `messages` | non-negative integer | Number of source usage events folded into the row. |

The request must include at least one row and at most `20,000` rows.

## Effort Row Contract

Each effort row is one daily session-level aggregate for `(date, agent)`. Counts are **sessions**, not requests or tokens — each session contributes its dominant effort level (ties → `mixed`). Levels are open-ended strings (`minimal` | `low` | `medium` | `high` | `xhigh` | `max` | `ultra` | `mixed` | future).

| Field | Type | Notes |
| --- | --- | --- |
| `date` | `YYYY-MM-DD` string | Local calendar date for the aggregate. |
| `agent` | string | Coding tool that produced the sessions. |
| `levels` | array of `{ level, sessionCount }` | Classified sessions by effort level. |
| `classifiedSessionCount` | non-negative integer | Sessions with a known dominant effort. |
| `unclassifiedSessionCount` | non-negative integer | Sessions without a classifiable effort. |

`effortSnapshotComplete` is accepted on the wire but does **not** delete unspecified dates — only provided keys are upserted.

## Idempotency

Ingestion is idempotent. Token rows are upserted by the composite key:

```txt
date + agent + provider + model + device + session
```

A missing `device` or `session` is stored as `null`, and the key treats nulls as equal, so rows from older clients still dedupe. `/usage` takes the largest copy of each session across devices before summing, so the same session reported by two machines counts once.

Effort rows are upserted by:

```txt
date + agent
```

**Non-decreasing on conflict.** Both tables guard against prune erosion: a day is overwritten only when the incoming snapshot is more complete — larger `totalTokens` for tokens, or larger `classifiedSessionCount + unclassifiedSessionCount` for effort. At an equal session total, effort classifications can update when classified coverage does not decrease and either coverage or the level distribution changes. This allows active sessions to change their dominant effort and previously unknown sessions to become classified. Identical snapshots and smaller re-parses from pruned logs are ignored. The whole incoming row wins together.

### Copied sessions

Claude repeats earlier messages when a session is copied, such as by a fork. Count each message id once, and send it under one session for good. For messages from `2027-01-01T00:00:00Z`, the collector uses the `requestSessionId` on the repeated line, which names the original session. For earlier messages, and lines without that field, it uses the session of the first file it reads: `.claude/projects`, then `.config/claude/projects`, then Xcode's Claude folder, each walked folder by folder with names sorted by bytes. Any other client that sends the same logs must follow the same rule.

## Cache Revalidation

`getUsageProfile` (tokens and effort) and the `/usage` page use the `max` cache profile and refresh on demand. The route revalidates the `usage` cache tag only when an upsert wrote at least one row: a resent snapshot that inserts or grows nothing leaves the cache untouched. Revalidation serves the old page while the next visit rebuilds it, so new rows appear from the visit after that. The model registry sync and repricing also revalidate `usage` when they change prices or display names.

`upserted` and `effortUpserted` in the response count the rows submitted, not the rows written.

## Ingesting From This Machine

The `agent-usage` CLI (a TypeScript collector in `apps/cli`, compiled with Bun) parses local agent logs and POSTs daily rows to the ingest endpoint.

```bash
pnpm usage:login   # once per server
pnpm usage:ingest
```

Sign in once per server (OAuth, admin account). Login follows `AGENT_USAGE_URL`, so a local dev server and production keep separate logins. Production tokens are stored in the Keychain; other servers keep theirs in a 0600 file in `~/.config/agent-usage`. The `pnpm usage:*` scripts run from source and refuse production. The installed collector defaults to production; `AGENT_USAGE_URL` points it at another server. Rows are sent with `costUsd: null`, and the route prices them after the model registry sync. The CLI sends token and effort rows together in each batch. Claude effort is read from `perTurnEffort` (preferred) or `effort`; Codex effort follows `turn_context.effort`. Each session contributes its dominant recorded effort per local day (ties → `mixed`), irrespective of how many models it uses. Streaming duplicates do not add votes. Sessions without recorded metadata remain unclassified; requests without a session identifier are excluded from effort counts. Each token batch carries the full effort aggregate for its dates and agents, so a day spanning batches repeats idempotently. The separate AgentUsage app can also send this contract.

The CLI sends only what changed. It keeps a per-server ledger (`sent.json` in `~/.config/agent-usage`) of the rows and effort days the server has acknowledged, written only after a `2xx` reply with `"ok": true`, batch by batch. A run sends the rows that are new or differ from the ledger, plus the token rows of any day whose effort changed on its own (a request needs at least one token row). When nothing changed it makes no request. Because the upserts are idempotent and keep the larger snapshot, anything the ledger misses (a crash, a timeout after the server committed) is simply sent again. It sends everything on the first run, when the ledger is unreadable or for another endpoint or device, after `agent-usage auth logout`, at least once every 24 hours (so a restored database heals itself), and with `agent-usage ingest --full`.

Optional environment variables:

- `AGENT_USAGE_URL` overrides the endpoint (`agent-usage ingest --url <URL>` wins over it), e.g. `https://blog.localhost/api/usage/ingest` for the local dev server (defaults to `https://ruchern.dev/api/usage/ingest`). A value that is not an `http` or `https` URL stops every command, rather than falling back to production
- `AGENT_USAGE_DRY_RUN=1` prints the payload without POSTing (same as `agent-usage ingest --dry-run`)

`TZ` must be a timezone name, such as `Asia/Singapore` or `Etc/GMT-8`; collection stops when it is an offset such as `+08`, which JavaScript would read as UTC and use to put usage on the wrong day.

Parsed logs are cached, so a run only reads files that changed since the last one. `agent-usage measure --no-cache` and `agent-usage ingest --no-cache` read every log file instead.

`agent-usage auth status` shows the stored sign-in for the current server without a network call.

To install the prebuilt collector and its LaunchAgent on a Mac without a checkout:

```bash
curl -fsSL https://github.com/ruchernchong/blog/releases/latest/download/install.sh | bash
```

Releases need Apple silicon and macOS 13. On any other Mac the same command installs v1.67.0, the last release that runs there, and `agent-usage update` stays on it.

`agent-usage update` installs the latest release in place after checking its SHA-256 (`--check` only reports the versions).

The CLI was renamed from `usage-ingest`. Each `AGENT_USAGE_*` variable falls back to its legacy `USAGE_INGEST_*` name when unset, so existing shells and `.envrc` files keep working.

The production database connection string stays inside the deployment environment. The local machine only sends the OAuth bearer and JSON rows.

## Example Request

```bash
curl -X POST "https://ruchern.dev/api/usage/ingest" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "rows": [
      {
        "date": "2026-06-02",
        "agent": "claude",
        "provider": "anthropic",
        "model": "claude-sonnet-4-5",
        "inputTokens": 1200,
        "outputTokens": 420,
        "cacheReadTokens": 3000,
        "cacheWriteTokens": 250,
        "reasoningTokens": 0,
        "totalTokens": 5870,
        "costUsd": "0.012345",
        "messages": 3
      }
    ],
    "effortRows": [
      {
        "date": "2026-06-02",
        "agent": "claude",
        "levels": [{ "level": "high", "sessionCount": 2 }],
        "classifiedSessionCount": 2,
        "unclassifiedSessionCount": 1
      }
    ],
    "effortSnapshotComplete": true
  }'
```

## Success Response

```json
{
  "ok": true,
  "upserted": 1,
  "effortUpserted": 1,
  "syncRunId": "run_123"
}
```

`effortUpserted` is `0` when `effortRows` is omitted or empty.

## Failure Modes

| Status | Cause |
| --- | --- |
| `401` | Missing or invalid OAuth access token, or a token not owned by an admin. |
| `400` | Request body does not match the ingest schema. |
| `500` | Database write or server-side ingestion failure. |

## API Reference

`GET /openapi.json` describes the public HTTP API in OpenAPI 3.1. Its `/api/usage/ingest` request body is generated from `usageIngestSchema`, so it stays in step with the contract above.

```txt
GET https://ruchern.dev/openapi.json
```

An unmatched `/api/*` path returns `404` with a JSON body:

```json
{
  "error": "not_found",
  "message": "No API route matches POST /api/nope",
  "hint": "The available endpoints are listed in the OpenAPI specification at https://ruchern.dev/openapi.json"
}
```

## Source Files

- `packages/usage/src/ingest.ts` defines the wire schema.
- `apps/cli` parses, folds, and posts token rows.
- `apps/web/src/app/api/usage/ingest/route.ts` authenticates and upserts rows.
- `apps/web/src/app/openapi.json/route.ts` builds the OpenAPI document; add a path there when adding a public API route.
- `apps/web/src/app/api/[...path]/route.ts` answers unmatched `/api/*` paths with the JSON 404.
- `apps/web/src/lib/queries/usage.ts` performs the chunked upsert and usage profile aggregation.
- `apps/web/src/schema/token-effort-usage.ts` defines the `token_effort_usage` table.
