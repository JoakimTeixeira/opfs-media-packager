import { expect, test } from "../../support/extension.ts";

test("should explain when a ready Track scan has no downloadable Topics", async ({
  extensionFixture,
}) => {
  const { context, extensionId, serviceWorker } = extensionFixture;
  const scanId = "empty-track-scan";

  await serviceWorker.evaluate(async (id) => {
    await chrome.storage.session.set({
      [`track-scan:${id}`]: {
        id,
        title: "Sample Track",
        status: "ready",
        rateLimited: false,
        nextTopicIndex: 0,
        currentTopicIndex: null,
        sourceTabId: null,
        startedAt: Date.now(),
        topics: [],
        discovered: [],
      },
    });
  }, scanId);

  const page = await context.newPage();

  try {
    await page.goto(
      `chrome-extension://${extensionId}/src/track.html?scan=${scanId}`,
    );

    await expect(page.locator(".topic-empty-state")).toHaveText(
      "No downloadable content was found for this Track.",
    );

    await expect(page.locator(".topic-resource-guide")).toHaveCount(0);
    await expect(page.locator("#download-all")).toBeDisabled();
  } finally {
    await page.close();
  }
});
