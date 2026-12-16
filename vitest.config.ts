import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "src/tests/{unit,integration,contract,architecture}/**/*.test.ts",
    ],
    pool: "vmThreads",
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "scripts/**/*.ts"],
      reporter: ["text", "json-summary", "lcov"],
      thresholds: {
        "src/lib/**/*.ts": { lines: 100, branches: 96, functions: 97 },
      },
    },
  },
});
