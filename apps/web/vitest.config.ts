import path from "node:path";
import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    // drizzle-kit loads every file in src/schema, so tests there break it.
    exclude: [...configDefaults.exclude, "src/schema/**"],
    coverage: {
      enabled: true,
      exclude: ["src/schema/**"],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        // next/link reads process.env at import time, which does not exist in the browser
        define: { "process.env": "{}" },
        // Pre-bundle deps that only browser tests import. Discovering them
        // mid-run makes Vite reload, which loads a second React and fails
        // every hook with "Cannot read properties of null" on a cold cache.
        optimizeDeps: {
          include: [
            "@heroui-pro/react/area-chart",
            "@heroui-pro/react/bar-chart",
            "@heroui-pro/react/data-grid",
            "@heroui-pro/react/number-value",
            "@heroui-pro/react/segment",
            "next/image",
            "next/server",
            "nuqs",
            "nuqs/adapters/testing",
            "nuqs/server",
            "react-dom/server",
          ],
        },
        test: {
          name: "browser",
          include: ["src/**/*.test.tsx"],
          // Real browsers treat unstyled, zero-size elements as hidden
          setupFiles: ["./src/app/globals.css", "./vitest.setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
