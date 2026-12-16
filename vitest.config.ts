import { defineConfig } from "vitest/config";
import {
  DOMAIN_COVERAGE_PATTERN,
  DOMAIN_COVERAGE_THRESHOLDS,
} from "./scripts/coverage-objectives.ts";

export default defineConfig({
  test: {
    include: [
      "src/tests/{unit,integration,contract,architecture}/**/*.test.ts",
    ],
    pool: "vmThreads",
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "scripts/**/*.ts"],
      exclude: ["src/tests/**", "**/*.d.ts"],
      reporter: ["text", "json-summary", "lcov"],
      thresholds: {
        [DOMAIN_COVERAGE_PATTERN]: DOMAIN_COVERAGE_THRESHOLDS,
      },
    },
  },
});
