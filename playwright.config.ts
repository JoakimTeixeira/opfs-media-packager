import { defineConfig } from "@playwright/test";

export default defineConfig({
  forbidOnly: true,
  fullyParallel: true,
  outputDir: "reports/playwright",
  reporter: [
    ["list"],
    ["json", { outputFile: "reports/ci-metrics/playwright-results.json" }],
  ],
  testDir: "src/tests/browser",
  projects: [
    { name: "extension", testMatch: "**/extension/**/*.spec.ts" },
    { name: "integration", testMatch: "**/integration/**/*.spec.ts" },
  ],
  timeout: 45000,
  use: { trace: "retain-on-failure" },
  workers: 4,
});
