import { test, expect } from "../../support/extension.ts";
import type { Locator } from "@playwright/test";
import { downloadRequest } from "./__fixtures__/download-data.ts";

async function expectAvailableQualities(quality: Locator): Promise<void> {
  const labels = ["720p", "480p", "360p", "240p"];

  await expect(quality.getByRole("option")).toHaveText(labels);

  for (const label of labels) {
    await expect(quality.getByRole("option", { name: label })).toBeEnabled();
    await quality.selectOption({ label });
    await expect(quality.locator("option:checked")).toHaveText(label);
  }
}

test("should keep every supplied quality selectable before and after a refresh", async ({
  extensionFixture,
}) => {
  const { context, extensionId, serviceWorker } = extensionFixture;

  await serviceWorker.evaluate(async (download) => {
    await chrome.storage.session.set({ "download-request:e2e": download });
  }, downloadRequest);

  const page = await context.newPage();

  try {
    await page.goto(
      `chrome-extension://${extensionId}/src/index.html?download-request=e2e`,
    );

    const quality = page.locator("#quality");

    await expect(quality).toBeEnabled();

    await expectAvailableQualities(quality);

    await expect(page.locator("#cancel")).toBeHidden();
    await expect(page.locator("#filename")).toBeEnabled();
    await expect(page.locator("#container")).toBeEnabled();
    await expect(page.locator("#concurrency")).toBeEnabled();
    await expect(page.locator("#download-subfolder")).toBeEnabled();
    await page.reload();
    await expect(quality).toBeEnabled();

    await expectAvailableQualities(quality);

    await expect(page.locator("#cancel")).toBeHidden();
    await expect(page.locator("#filename")).toBeEnabled();
    await expect(page.locator("#container")).toBeEnabled();
    await expect(page.locator("#concurrency")).toBeEnabled();
    await expect(page.locator("#download-subfolder")).toBeEnabled();
  } finally {
    await page.close();
  }
});
