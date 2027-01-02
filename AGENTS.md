# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Commands

### Development

Never bypass the minimum package release age or add `minimumReleaseAgeExclude`; choose versions that satisfy the policy.

- `pnpm dev` - Start the web development server via Turborepo (served on a `portless` `.localhost` URL, not raw `localhost:3000`)
- `pnpm build` - Build all workspace packages
- `pnpm build:analyze` - Production build of the web app with a Turbopack bundle report (`next build --analyze`), written to `apps/web/.next/diagnostics/analyze`
- `pnpm start` - Start the web production server
- `pnpm lint` - Run linting across workspaces with Biome
- `pnpm knip` - Find unused files, exports, and dependencies (root config in `knip.json`)
- `pnpm format` - Format code with Biome
- `pnpm typecheck` - TypeScript type checking across workspaces

### Database

- `pnpm db:generate` - Generate migrations from schema
- `pnpm db:migrate` - Run database migrations
- `pnpm db:push` - Push schema changes to database
- `pnpm db:pull` - Pull schema from existing database
- `pnpm db:check` - Check migration consistency
- `pnpm db:up` - Upgrade the migrations folder and snapshots to the current drizzle-kit format
- `pnpm db:studio` - Open Drizzle Studio
- `pnpm db:seed` - Seed database with test data
- `pnpm auth:generate` - Regenerate the Better Auth Drizzle schema (core + `jwt`/OAuth provider tables) into `apps/web/src/schema/auth.ts`

### Testing

- `pnpm test` - Run all tests
- `pnpm test:watch` - Run tests in watch mode
- `pnpm --filter @workspace/web test <path>` - Run a specific web test file
- `pnpm --filter @workspace/cli compare` - Compile the collector and check its rows against the installed one on real logs (dry runs); run it after changing a parser or upgrading Bun
- Web tests use Vitest projects: `*.test.ts` run in `node`, `*.test.tsx` run in Chromium via Browser Mode (`vitest-browser-react`). First run needs `pnpm --filter @workspace/web exec playwright install chromium`

### Release

- `pnpm release` - Create semantic release

### Usage Analytics Ingestion

Model pricing/metadata is a DB-backed registry (the `model` table), synced on
demand when an ingest carries a model id with no display name in the registry,
at most once per 24 hours, from **AI Gateway**, **models.dev**, and
**OpenRouter**, plus curated MCP-editable overrides (`is_override`
rows, which win the merge). This replaces the former hardcoded pricing constants
so a newly-released model prices automatically once a live source lists it; an
override is the no-deploy fix for internal/routed slugs no public source carries.
See `packages/usage/src/registry.ts` (pure normalise/merge) and
`apps/web/src/lib/queries/models.ts` (`syncModelRegistry`).
The ingest route skips the sync when every ingested model id already has a
display name; otherwise it claims an atomic Redis `SET NX EX` gate before
enqueueing the sync workflow. The 24-hour window is shared across devices, batches and server
instances, with separate keys for production, preview and development. An enqueue
failure releases its own claim for the next ingest to retry; a Redis failure skips
scheduling while usage ingestion continues. A queued workflow keeps its daily
window even if execution ultimately fails after its step retries.

- `pnpm usage:login` / `pnpm usage:measure` / `pnpm usage:ingest` - the `agent-usage`
  CLI, a TypeScript collector (`apps/cli`) compiled to one app with Bun 1.5, run from source via
  `turbo run @workspace/cli#…`. Read `apps/cli/README.md` before changing it. Parses Claude, Codex,
  OpenCode, Cursor, and Grok on this machine. `ingest` POSTs daily rows with
  `costUsd: null` to `POST /api/usage/ingest`, which upserts them with that server's
  own `DATABASE_URL`, prices them, and schedules a model registry sync when a model id has
  no display name and its 24-hour window permits. The target is
  `AGENT_USAGE_URL` (set to `https://blog.localhost/api/usage/ingest` in the local
  `.envrc`), defaulting to production. Login (OAuth, admin account) follows
  the same server. Production tokens live in the Keychain; each non-production server
  keeps its own in a 0600 file in `~/.config/agent-usage`, so local and production
  logins never mix. Run from source it refuses production. `AGENT_USAGE_DRY_RUN=1` prints the payload
  without POSTing. Each install sends a `device` id (a hash of the Mac's LocalHostName, saved
  to `~/.config/agent-usage/device-id` on first use), and every row carries a hashed `session`
  id; the CLI POSTs in batches of 5,000 rows. It sends only rows that differ from what the
  server last acknowledged (a per-server `sent.json` ledger in `~/.config/agent-usage`, written
  only after a 2xx with `"ok": true`), so an idle run makes no request; it sends everything on the first run,
  once a day, after `auth logout`, and with `ingest --full`. `token_usage` is keyed per device and session,
  and `/usage` takes the largest copy of each session across devices before summing, so
  separate work on several Macs adds up while a session copied by Migration Assistant counts
  once. Rows with no session (older clients, and history from before sessions were sent) are
  weighed against that day's session total and the larger wins, which keeps days whose agent
  logs have since been pruned (Claude clears sessions after 30 days). Clients sending no
  device store `null`, which the `NULLS NOT DISTINCT` key still dedupes. Commands (`src/commands.ts`, which also drives help and completions): `measure [--json] [--no-cache]`, `run` (what the LaunchAgent runs), `ingest [--dry-run] [--url <URL>] [--full] [--no-cache]`
  (flags win over `AGENT_USAGE_DRY_RUN` / `AGENT_USAGE_URL`), `auth login|logout|status`
  (hidden `login`/`logout` aliases), `update [--check]` (self-update from the latest release),
  `uninstall [--yes]` and `completions <zsh|bash|fish>`; no subcommand
  prints help. The installed binary defaults to production. Releases are tags only
  (no release commit), so `agent-usage-build.yml` stamps the release version into
  `apps/cli/package.json` at build time. The committed version stays `0.0.0`, which a build from a checkout reports and which
  shows no update notice. A release build prints a once-a-day notice to run
  `agent-usage update` in interactive terminals (`AGENT_USAGE_NO_UPDATE_CHECK=1` disables it). The CLI was
  renamed from `usage-ingest`: each `AGENT_USAGE_*` variable falls back to its legacy
  `USAGE_INGEST_*` name when unset, and the Keychain item and client id file
  migrate on their own, so nobody signs in again; the old LaunchAgent is removed by hand. Install
  (LaunchAgent): `curl -fsSL https://github.com/ruchernchong/blog/releases/latest/download/install.sh | bash`
  runs `apps/cli/macos/install.sh`, which pulls the prebuilt binary from the
  latest monorepo release (`ci.yml` runs `agent-usage-build.yml` after semantic-release
  and attaches the package and `install.sh`); the same script builds from source when run
  in a checkout.
  `agent-usage update` verifies the release package's SHA-256, swaps the binary in by
  rename, and reruns the package's own
  `install.sh` to refresh the LaunchAgent. Releases need Apple silicon and macOS 13; `install.sh`
  gives any other Mac v1.67.0, the last Rust release. See
  README.md “Usage collector (macOS)” and `apps/cli/macos/INSTALL.md`.

The `agent-usage` CLI sends daily session-level `effortRows` alongside token rows
in each ingest batch. Claude effort comes from `perTurnEffort` / `effort`; Codex
effort comes from `turn_context` settings. Each session contributes its dominant
recorded effort per local day (ties → `mixed`); missing metadata is unclassified.
The separate AgentUsage app may also send the same contract. `/usage` folds
`token_effort_usage` into an all-time distribution. Equal-size effort snapshots
can refresh classifications when classified coverage does not decrease; smaller
snapshots are ignored to preserve history when logs are pruned.

### MCP Server

- `pnpm mcp` - Start the private workspace MCP server for blog management

## MCP Server

An MCP (Model Context Protocol) server for managing blog posts and media via Claude Code.

### Available Tools

**Post Tools:**

- `list_posts` - List posts with optional status/limit/offset filters
- `get_post` - Get single post by ID or slug
- `create_post` - Create new post with auto-generated metadata
- `update_post` - Update existing post
- `delete_post` - Soft delete a post
- `restore_post` - Restore soft-deleted post
- `publish_post` - Publish a draft (sets publishedAt)

**Media Tools:**

- `list_media` - List uploaded media with search
- `get_media` - Get single media item
- `request_upload` - Get presigned R2 upload URL
- `confirm_upload` - Confirm upload and create database record
- `upload_from_path` - Upload image directly from local file path (stdio server only)
- `upload_from_url` - Upload image from a public URL
- `delete_media` - Soft delete media

**Model Registry Tools:**

- `list_model_overrides` - List curated pricing overrides (`model` rows with `is_override`), optional provider filter
- `get_model` - Get a single model registry row by (provider, id) with merged pricing/metadata + source provenance
- `upsert_model_override` - Create/update a curated pricing/metadata/alias override (rates USD per 1M tokens); wins over the live LiteLLM/models.dev sources and reprices N.A. rows immediately
- `delete_model_override` - Delete a curated override (only `is_override` rows; source-derived rows are refreshed on the next ingest)

### Configuration

The MCP server is configured in `.mcp.json` and uses stdio transport for local CLI integration.

`createServer(deps)` (`packages/mcp/src/server.ts`) keeps its import graph free of Next.js
(`server-imports.test.ts` enforces this). Hosts inject `revalidateTags(tags)` and `localFiles`
(registers `upload_from_path`). `/api/mcp` revalidates in-process with no local files; the stdio
entry POSTs `{ tags }` to `REVALIDATE_URL` with `Bearer REVALIDATE_SECRET`, or warns and skips
revalidation when either is unset. Tag and Redis invalidation lives in the Next-free
`lib/services/post-cache.ts` and `lib/queries/usage-reprice.ts`.

### Remote Access

The MCP server is also available as a serverless API route for remote access from Claude Desktop, Claude Code, or the
Claude mobile app.

**Endpoints (dual-run):** `https://ruchern.dev/api/mcp` (not in `.mcp.json`: each session's probe of it booted a cold function) and the
Worker at `https://mcp.ruchern.dev/mcp` (`blog-worker`). Both serve the same tools and data
until `/api/mcp` is retired. A third, `https://<project>.vercel.app/mcp` (Hono on Vercel, `sin1`),
serves the same tools for comparison with the Worker.

**Auth:** OAuth only (admin account, `mcp` scope). Clients discover the provider via
`/.well-known/oauth-protected-resource` on the endpoint's own origin, self-register, and sign
in at `/consent`; no static token or session is accepted. Add the URL as a remote MCP server
with no `headers` (Claude Code: `"type": "http"`, then authenticate via `/mcp`). Each
endpoint publishes its own server URL as `resource` (MCP clients reject one that does not cover
the URL they connect to, and request it as the token audience): `https://ruchern.dev/api/mcp`
(`MCP_RESOURCE`, metadata at `/.well-known/oauth-protected-resource/api/mcp`) and
`https://mcp.ruchern.dev/mcp` (`MCP_WORKER_RESOURCE`), and the Vercel server's
`https://<project>.vercel.app/mcp` (`MCP_VERCEL_RESOURCE`). The root metadata keeps the provider issuer
(`https://ruchern.dev/api/auth`), the audience the CLI requests for `/api/usage/ingest`.
`oauthProvider` lists all of them in `resources` (the Vercel one only when `MCP_VERCEL_RESOURCE`
is set), and each endpoint only accepts tokens issued for
its own audience.

### MCP Worker

`apps/mcp-worker` (`@workspace/mcp-worker`, Worker `blog-mcp`) serves the same `createServer`
at `POST /mcp` on Cloudflare Workers, bundling `packages/mcp` and its `@/` imports from
`apps/web/src` through tsconfig `paths`. It mirrors `/api/mcp`: stateless transport, OAuth-only
auth (jose against `${BETTER_AUTH_URL}/api/auth/jwks`, cached per colo for an hour through the
Cache API, then the shared client/user lookup in `lib/api/oauth-user.ts`), revalidation over HTTP
via `@workspace/mcp/revalidate-tags`, and no `upload_from_path`. `placement.region` pins it to
`aws:ap-southeast-1` next to Neon; smart placement never had enough traffic to place it. It is
served on the `mcp.ruchern.dev` custom domain (`routes` in
`wrangler.jsonc`), with `GET /health` and the protected-resource metadata at
`/.well-known/oauth-protected-resource/mcp` (and the root `/.well-known/oauth-protected-resource`);
its 401/403 challenges point `resource_metadata` at the `/mcp` document on its own origin. There is no CI deploy.

- `pnpm dev:mcp-worker` - `wrangler dev`; copy `.dev.vars.example` to `.dev.vars` first
- `pnpm --filter @workspace/mcp-worker exec wrangler deploy --dry-run --outdir dist` - Bundle without deploying; the bundle must contain no `next/*` module
- Deploy manually from `apps/mcp-worker` with `pnpm exec wrangler deploy` (Cloudflare login required); the first deploy creates the `mcp.ruchern.dev` DNS record and certificate
- Secrets (`wrangler secret put`): `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`/`TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_*`, `REVALIDATE_SECRET`. `BETTER_AUTH_URL` and `REVALIDATE_URL` are vars in `wrangler.jsonc`. `DATABASE_URL` must be set: `neon()` throws at isolate start without it

### MCP Vercel

`apps/mcp-vercel` (`@workspace/mcp-vercel`) serves the same `createServer` as a Hono app on
Vercel Functions (Bun 1.4 via `bunVersion`, Fluid compute, `sin1`), on its own Vercel project's default
`*.vercel.app` URL, so it can be compared with the Worker. The project's Root Directory is
`apps/mcp-vercel`, with "Include files outside the Root Directory" left on. It serves the
Worker's routes (`POST /mcp`, `GET /health` and both protected-resource metadata paths) with
the same auth and revalidation, plus a `Server-Timing` header (`auth`, `mcp`, `total`). HEAD
on `/health` and the metadata paths returns 200 (Hono dispatches HEAD as GET), where the Worker
returns 404; HEAD `/mcp` is still 405. There is no CI deploy.

- `VERCEL_EXPERIMENTAL_BACKENDS=1` must be set on the project: the default Hono builder
  transpiles each file on its own and resolves neither the `@/` alias nor extensionless imports
- Env vars (Production and Preview): see `apps/mcp-vercel/.env.example` (`DATABASE_URL`,
  `UPSTASH_REDIS_REST_URL`/`TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_*`, `REVALIDATE_SECRET`,
  `BETTER_AUTH_URL`, `REVALIDATE_URL`, `MCP_VERCEL_RESOURCE`)
- `MCP_VERCEL_RESOURCE` (`https://<project>.vercel.app/mcp`) must also be set on the web
  project, so the provider accepts it as an audience. Unset, the metadata paths return 503 and
  every `POST /mcp` returns 401

## OAuth Provider

The app is its own OAuth 2.1 / OIDC provider via the `@better-auth/oauth-provider`
plugin (`oauthProvider`) paired with the `jwt()` plugin (`apps/web/src/lib/auth.ts`).
Clients authenticate users with the Authorization Code flow (PKCE required) and use
the issued access token as a bearer against protected routes (e.g.
`POST /api/usage/ingest`). Public clients (no secret) are supported and clients
self-register via dynamic client registration. The required consent screen lives at
`/consent` (`apps/web/src/app/consent/`).

- **Discovery:** `/api/auth/.well-known/openid-configuration`; MCP clients also read RFC 9728 protected-resource metadata at `/.well-known/oauth-protected-resource` (`apps/web/src/app/.well-known/oauth-protected-resource/route.ts`)
- **Authorization server metadata (RFC 8414):** `/api/auth/.well-known/oauth-authorization-server` from the auth handler, plus `/.well-known/oauth-authorization-server/api/auth` (the path-inserted form for the `/api/auth` issuer) and the bare `/.well-known/oauth-authorization-server`, both served by `oauthProviderAuthServerMetadata(auth)` route files under `apps/web/src/app/.well-known/oauth-authorization-server/`
- **Endpoints:** `/api/auth/oauth2/authorize`, `/api/auth/oauth2/token`, `/api/auth/oauth2/userinfo`, `/api/auth/oauth2/register`, `/api/auth/oauth2/introspect`, plus JWKS at `/api/auth/jwks`
- **Scopes:** `openid`, `profile`, `email`, `offline_access`, and `mcp` (configured in `oauthProvider`). The `mcp` scope gates the MCP API — a token without it gets `403 insufficient_scope`
- **Schema:** `oauthClient`, `oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, and `jwks` — generated via `pnpm auth:generate` into `apps/web/src/schema/auth.ts` (no separate `oauth.ts`)
- **Token validation:** `validateMcpAuth` (`lib/api/mcp-auth.ts`) verifies an OAuth bearer with `verifyAccessToken` from `better-auth/oauth2`, passing an explicit `jwksUrl` (`${OAUTH_RESOURCE}/jwks`) for local JWKS verification, then rejects tokens from a disabled `oauthClient` and loads the owning user/role by the token subject. The `/api/mcp` route additionally requires the `mcp` scope. Access/refresh tokens are stored hashed.

### Client flow

1. Register a client at `POST /api/auth/oauth2/register` (e.g. a public client with `token_endpoint_auth_method: "none"` and a custom redirect URI), or configure a trusted client in the plugin options.
2. Generate a PKCE `code_verifier` → `code_challenge` (S256).
3. Authorize: `GET /api/auth/oauth2/authorize?response_type=code&client_id=…&redirect_uri=…&code_challenge=…&code_challenge_method=S256&scope=openid%20email%20mcp&resource=<api base url>&state=…`. Include the `mcp` scope for MCP API access. Pass `resource` (RFC 8707) so the access token is issued as a JWT verifiable via JWKS; the user approves at `/consent`.
4. Exchange the code at `POST /api/auth/oauth2/token` for an access (and refresh) token.
5. Send `Authorization: Bearer <access_token>` to protected routes.

## Architecture Overview

A pnpm/Turborepo monorepo for the Next.js 16 portfolio website, private MCP server, and usage tooling.

### Tech Stack

- **Framework**: Next.js 16.5 with App Router and React 19.3
- **Monorepo**: pnpm workspaces with Turborepo
- **Content**: Database-backed MDX with next-mdx-remote
- **Database**: Neon PostgreSQL with Drizzle ORM
- **Storage**: Cloudflare R2 for media assets
- **Authentication**: Better Auth with OAuth (GitHub, Google); also acts as an OAuth 2.1 / OIDC provider (`@better-auth/oauth-provider` + `jwt()`)
- **Cache**: Upstash Redis for related posts, analytics, and post statistics
- **UI**: HeroUI v3 — Pro (`@heroui-pro/react`) + OSS (`@heroui/react`)
- **Styling**: Tailwind CSS v4
- **Testing**: Vitest (Node for `*.test.ts`, headless Chromium Browser Mode with `vitest-browser-react` for `*.test.tsx`)
- **Code Quality**: Biome for linting/formatting, TypeScript 7 (strict mode)

### Key Features

- **Blog System**: Database-backed MDX with automatic metadata generation
- **Content Studio**: CMS at `/studio` for managing posts and media
- **Post Statistics**: Client-side views tracking (likes temporarily disabled)
- **Related Posts**: Tag-based recommendations using Jaccard similarity
- **OpenGraph Images**: Dynamic OG image generation via `opengraph-image.tsx` route files
- **Series Support**: Organise posts into series with navigation and ordering
- **Analytics**: PostHog-backed dashboard (Query API) with Vercel Analytics
- **Public rendering**: Pages under `app/(main)` enforce `ensureStatic = "navigation"`. Data-backed server sections cache their rendered output with explicit `cacheLife` profiles; nested query tags propagate to those caches. Post changes invalidate list, featured, count, article and related-post caches, and series cards also depend on `posts:list`. Dashboard metrics prerender from cached queries; GitHub, PostHog and most other cached scopes use `cacheLife("max")` (30-day refresh) to keep background rebuilds rare on Hobby; authentication and Studio checks remain request-time. Article builds require at least one published slug from `generateStaticParams()`; `blog/[slug]/loading.tsx` provides the partial-prefetch shell while URL parameters resolve.
- **Usage Page**: Public `/usage` page built from the cached `getUsageProfile()` (`lib/queries/usage.ts`). A row of all-time figures, then Activity: a daily skyline over the heatmap, with the 1B+ days listed below. The Explorer follows (DataGrid from `lg`, two-line rows capped at 10 below it), with "This period", cache and effort levels beside it from `xl`, then stack shift (last 3 months unless `?range=` says otherwise). The Explorer hides its Provider and Messages columns until asked, so it fits two thirds of the width. From `xl`, its Provider and Agent views chart the rows' last 90 days under their short tables (`usage-breakdown-trend.tsx`), filling the height of the views beside them; agents take the stack chart's colour order. `HIGH_USAGE_TOKENS` (1B) sets the day count and list, the skyline's line and the heatmap's top step together; the heatmap steps are fixed, not quantiles (`heatmap-intensity.ts`). The profile and page use `cacheLife("max")`; ingest revalidates `usage` only when its upserts wrote at least one row, because rebuilding `/`, `/usage` and its OG image after every 15-minute ingest used up Hobby's Active CPU. The homepage token stat reads `getHomeTokenTotal()` (`cacheLife("max")`, tag `usage:home`), which loads the profile uncached so the `usage` tag does not reach `/`. A `?model=` profile drawer opens from the Profile button on each Explorer model row. Pure aggregation and shaping live in `@workspace/usage` (`narrative` for the OG image, `period-comparison`, `weekly-insights`, `model-character`). Identity charts use the validated `--series-*` tokens in `globals.css`; magnitude uses the coral `--chart-*` ramp, which mirrors in dark mode so `--chart-1` is always the strongest step; the heatmap reverses it in dark mode, so its busiest days are the darkest in both themes
- **LLM SEO**: Dynamic `/llms.txt` endpoint for LLM crawlers, with "When to use this site" and "How to call it" sections for agents (`lib/llms.ts`)
- **Structured data**: `StructuredData` renders JSON-LD as a plain `<script>` in the server HTML (not `next/script`, which keeps it out of the HTML). The homepage describes a schema.org `Person`
- **Markdown negotiation**: A request whose `Accept` lists `text/markdown` gets Markdown for the homepage (`/` rewrites to `/index.md`, the `/llms.txt` content from `lib/llms.ts`) and for unknown paths (a `fallback` rewrite to `/not-found.md`, which keeps the 404 status). Both rewrites live in `next.config.ts`; every other page still answers with HTML, including a missing `/blog/[slug]`
- **OpenAPI**: `/openapi.json` (`app/openapi.json/route.ts`) describes the public API in OpenAPI 3.1; the ingest body is generated from `usageIngestSchema`. Add a path there when adding a public API route. Studio routes are left out on purpose
- **API 404s**: `app/api/[...path]/route.ts` answers any unmatched `/api/*` path with JSON (`error`, `message`, `hint`) in place of the HTML 404 page
- **RSS Feed**: Dynamic `/feed.xml` endpoint
- **OAuth Provider**: The app is its own OAuth 2.1 / OIDC provider via `@better-auth/oauth-provider` (`oauthProvider`) with the `jwt()` plugin. Clients authenticate users with the Authorization Code flow (PKCE required) and use the issued JWT access token as a bearer; public clients self-register via dynamic client registration and approve access at `/consent`. Discovery at `/api/auth/.well-known/openid-configuration`. Protected routes verify OAuth bearers in `validateMcpAuth` (`lib/api/mcp-auth.ts`) via `verifyAccessToken` from `better-auth/oauth2` with an explicit JWKS URL (local JWKS)

### Temporary Changes

- **Likes Feature Disabled**: The likes functionality is currently commented out to enable static generation of blog
  post pages. The code is preserved in comments for potential future re-enablement. Views are now tracked client-side
  using React 19's `useEffectEvent`.

### Project Structure

```
apps/
├── web/              # @workspace/web Next.js app for ruchern.dev
│   ├── src/app/      # App Router routes, Studio, API routes, and auth pages
│   ├── src/components/
│   ├── src/lib/      # Web-owned queries, services, API utilities, and OG helpers
│   ├── src/schema/   # Drizzle ORM database schemas
│   ├── public/
│   └── migrations/
├── mcp-worker/       # @workspace/mcp-worker Cloudflare Worker serving the MCP server
├── mcp-vercel/       # @workspace/mcp-vercel Hono app on Vercel serving the MCP server
└── cli/              # @workspace/cli agent-usage usage collector CLI (macOS), compiled with Bun
packages/
├── mcp/              # @workspace/mcp private MCP server package
└── usage/            # @workspace/usage usage types, ingest schema, pricing, and aggregation helpers
docs/                 # Agent reference, published with Docs7: OAuth client integration and the usage ingest contract
```

### Layered Architecture

1. **Database Layer** (`lib/queries/`) - Pure Drizzle ORM queries
2. **Service Layer** (`lib/services/`) - Business logic with class-based services
3. **API Utilities** (`lib/api/`) - Standardised route handlers
4. **Actions** (`app/_actions/`) - Server actions for mutations only

### Database

- **PostgreSQL**: Schema in `apps/web/src/schema/` (posts, sessions, media, auth)
- **Redis**: Post stats, popular posts, related posts cache, analytics

## Environment Variables

See `apps/web/.env.example` for all required variables:

- `NEXT_PUBLIC_BASE_URL` - Base URL for the application (e.g., https://ruchern.dev)
- `DATABASE_URL` - Neon PostgreSQL connection string
- `UPSTASH_REDIS_REST_URL/TOKEN` - Redis connection
- `BETTER_AUTH_SECRET/URL` - Authentication
- `GITHUB_CLIENT_ID/SECRET` - GitHub OAuth
- `GOOGLE_CLIENT_ID/SECRET` - Google OAuth
- `GH_ACCESS_TOKEN` - GitHub API access token for repository data
- `IP_SALT` - Salt for hashing IP addresses (privacy protection)
- `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` - PostHog project token from the Vercel integration
- `NEXT_PUBLIC_POSTHOG_HOST` - PostHog ingest host from the Vercel integration, using EU Cloud
- `POSTHOG_PROJECT_ID` - PostHog numeric project ID for server-side Query API
- `POSTHOG_API_KEY` - PostHog Personal API Key with `query:read` scope
- `CLOUDFLARE_ACCOUNT_ID` - R2 storage
- `R2_ACCESS_KEY_ID/SECRET_ACCESS_KEY/BUCKET_NAME/PUBLIC_URL` - R2 config
- `REVALIDATE_SECRET` - Bearer for `POST /api/revalidate` (`{ tags: string[] }`), which lets the external MCP server invalidate Cache Components after a database write. Only allowlisted tags (see the route) are accepted; unset → 401
- `REVALIDATE_URL` - Optional, stdio MCP server, MCP Worker and Vercel MCP server only: the `POST /api/revalidate` URL it calls with `REVALIDATE_SECRET`; without both, each server skips cache revalidation
- `MCP_VERCEL_RESOURCE` - Optional: the Vercel MCP server's resource URL (`https://<project>.vercel.app/mcp`); unset, the provider does not accept it as an audience. The OAuth provider (the only MCP auth) needs no other env vars

## Code Conventions

### Language

**Use English (Singapore)** for all content:

- British English spelling (e.g., "colour", "optimise", "centre")
- Date format: DD/MM/YYYY or DD Month YYYY
- Time format: 24-hour (e.g., 14:30)

### File Structure

- TypeScript strict mode with app-local path aliases (`@/*`) and private workspace packages (`@workspace/*`)
- kebab-case for filenames
- New tests are colocated with their source as `*.test.{ts,tsx}` (e.g. `usage-hero.tsx` + `usage-hero.test.tsx`)
- Named exports preferred

### Testing

- Use `it("should...")` convention for test descriptions
- Mock external dependencies (database, cache, APIs)
- Test behaviour, not implementation details

### Components

- **Use HeroUI for UI**: HeroUI Pro (`@heroui-pro/react`) first, then HeroUI OSS
  (`@heroui/react`) as fallback. shadcn has been fully removed.
- HeroUI v3 conventions: `onPress` (not `onClick`), `isDisabled` (not `disabled`), compound
  components (`Card.Header`, `Select.Trigger`, `Modal.Backdrop`); `TextField` owns controlled
  `value`/`onChange(string)`; badges are `Chip`; style links as buttons with
  `buttonVariants()` from `@heroui/styles` on a Next `Link` (avoid `render` props)
- Icons come from `@hugeicons/*` (HeroUI ships none)
- Use `cn()` from `@heroui/react` for conditional class merging
- Follow component-naming skill conventions

### Tailwind CSS v4

- CSS-based configuration in `apps/web/src/app/globals.css`
- OKLCH colour space for semantic tokens
- Use `flex gap-*` instead of `space-y-*` or `space-x-*`
- Use even spacing values: `gap-2, gap-4, gap-6, gap-8, gap-12`
- Prefer `margin-bottom` over `margin-top`
- Semantic colours: `foreground`, `muted`, `accent`, `border`, `background`, `primary`

### Error Handling

- Use `ERROR_IDS` from `@/constants/error-ids` for consistent logging
- Use `logError()`, `logWarning()`, `logInfo()` from `@/lib/logger`
- API routes use utilities from `@/lib/api/` for standardised responses

## Claude Code Skills

Project-specific skills are available in `.claude/skills/`:

- **component-naming** - React component naming conventions (PascalCase, Domain+Role pattern, compound components)
- **design-language-system** - Visual design tokens (coral OKLCH colours, typography, spacing, animations)
The blog skills live in `skills/` at the repo root, so other agents can install them with
`pnpm dlx skills add ruchernchong/blog`. `.claude/skills/` symlinks to them for Claude Code. Keep their frontmatter to
the Agent Skills spec (`name` and `description` only) and reference each other by name, not by path:

- **blog-style** - Voice and formatting for posts on ruchern.dev (Singapore English, words to avoid, structure, code
  blocks, links, images, before and after examples in `references/`)
- **blog-writing** - The fixed six-step process for every post: the work, a High/Medium/Low triage, evidence, plan,
  draft, and the exact hand-over; also editing and auditing existing posts (`references/`, outlines in `assets/`)

Invoke skills with `/component-naming`, `/design-language-system`, `/blog-style`, or `/blog-writing` when relevant.

## Documentation

- Update AGENTS.md when changing commands or architecture
- Update README.md when modifying tech stack
- `docs/` holds reference for agents and is published as a Docs7 site at `https://docs.ruchern.dev`
  (`docs/docs.json`; every push to `main` deploys it, so its contents are public). `docs/mcp-server.md` is the public page for the MCP server: update it when the endpoints, auth or tool list change. Read `docs/oauth-provider.md` before
  working on an OAuth client or token validation, and `docs/usage-ingestion.md` before changing
  `POST /api/usage/ingest` or anything that sends to it; update them in the same change. List a new page in the
  `docs.json` navigation and give it `title` and `description` frontmatter


<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Prefer the Next.js docs bundled with the app at `apps/web/node_modules/next/dist/docs/` (or the nearest `node_modules/next/dist/docs/`) before writing Next.js code. Heed deprecation notices.

**Keep this block.** It mirrors the managed agent rules Next maintains under `apps/web/AGENTS.md`. Do not restore the legacy `NEXT-AGENTS-MD` / `.next-docs` index.
<!-- END:nextjs-agent-rules -->
