import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

/**
 * End-to-end tests run against a production build that exposes the Next.js
 * testing API. Build first with `EXPOSE_TESTING_API=1 pnpm build`; see
 * `instant-nav.rig.md`.
 */
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `next start --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
