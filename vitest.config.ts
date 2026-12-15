import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    globalSetup: ["tests/integration/global-setup.ts"],
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        "postgresql://app:app_local_only@127.0.0.1:55440/pricing_test",
      LOG_SILENT: "1",
    },
    fileParallelism: false,
    environment: "node",
  },
});
