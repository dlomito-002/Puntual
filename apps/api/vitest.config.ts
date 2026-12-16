import { defineConfig } from "vitest/config";

const UN_MINUTO_MS = 60_000;

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/setup-global.ts"],
    hookTimeout: 3 * UN_MINUTO_MS,
    testTimeout: UN_MINUTO_MS,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // main.ts solo arranca el proceso; se cubre al levantar la app en despliegue.
      exclude: ["src/main.ts"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
