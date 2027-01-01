import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: ["tests/engine.ts"], environment: "node", include: ["tests/e2e/**/*.test.ts"], testTimeout: 600_000, hookTimeout: 1_800_000, fileParallelism: false },
});
