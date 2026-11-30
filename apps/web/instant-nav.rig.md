# instant-nav rig: blog-web

- BUILD: `EXPOSE_TESTING_API=1 pnpm --filter @workspace/web build`, served by Playwright's `webServer` (`next start --port 3100`). The build reads the database in `DATABASE_URL`.
- EXPOSE: `EXPOSE_TESTING_API=1` at build time sets `experimental.exposeTestingApiInProductionBuild` in `next.config.ts`. It is never set on Vercel.
- RUN: `pnpm --filter @workspace/web test:e2e` (`playwright test`, `baseURL` `http://localhost:3100` from `playwright.config.ts`).
- TEST USER: public; no authentication. State: the usage data in the build's database.
- DRIFT: an empty `token_usage` table replaces the heatmap and stack-shift charts with "No activity yet.", so their markers would be absent. None known otherwise.
- CONTRACTS: `/usage`, initial load. Shell: the `Usage` heading and the `activity`, `period`, `stack` and `explorer` sections. The page is fully static, so nothing is deferred on the server and `instant()` cannot fail on these sections: they read URL state on the client and were only missing before hydration. The checks with JavaScript disabled are the ones that prove each section is in the prerendered HTML.
- LOOP: local build, then test; `webServer` starts and stops the server. No step needs the user.
- LIVENESS: n/a; local build and start.
- WALLS: `pnpm start` wraps `next start` in `portless`, so the rig calls `next start` directly. Vercel Analytics scripts 404 locally and log console errors; they are unrelated.
