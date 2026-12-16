import playwrightPackage from "@playwright/test/package.json" with { type: "json" };

if (playwrightPackage.version !== "1.58.2") {
  throw new Error(
    "Update the Playwright image in CI to match package-lock.json.",
  );
}
