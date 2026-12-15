import { defineConfig } from "vitest/config";

// Load runs against the compose stack: npx vitest run --config vitest.load.config.ts
export default defineConfig({
  test: {
    include: ["tests/load/**/*.load.ts"],
    testTimeout: 600_000,
    env: {
      DATABASE_URL: "postgresql://app:app_local_only@127.0.0.1:55440/pricing",
      LOG_SILENT: "1",
    },
  },
});
