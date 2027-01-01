import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { target: "es2022" },
  worker: { format: "es" },
  test: { environment: "node", exclude: ["tests/e2e/**", "node_modules/**", ".claude/**"], setupFiles: ["tests/engine.ts"] },
});
