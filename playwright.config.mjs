import { defineConfig } from "@playwright/test";

export default defineConfig({
  forbidOnly: true,
  fullyParallel: true,
  outputDir: "reports/playwright",
  reporter: "list",
  testDir: "src/tests/browser",
  timeout: 45000,
  use: { trace: "retain-on-failure" },
  workers: 6,
});
