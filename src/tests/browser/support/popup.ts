import {
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";

export async function createPopupSource(
  context: BrowserContext,
  serviceWorker: Worker,
  sourceUrl: string,
): Promise<{ source: Page; tabId: number }> {
  const source = await context.newPage();

  await source.route(sourceUrl, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Sample Topic</title><main></main>",
    }),
  );

  await source.goto(sourceUrl);
  await source.bringToFront();

  const tabId = await serviceWorker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });

    return tab?.id;
  }, sourceUrl);

  if (tabId === undefined) {
    throw new Error("The popup source tab was not found.");
  }

  // Wait for the background worker to initialize this navigation before
  // tests seed detection and outline data for the source tab.
  await expect
    .poll(() =>
      serviceWorker.evaluate(async (id) => {
        const key = `detections:${id}`;
        const stored = await chrome.storage.session.get(key);
        const state: unknown = stored[key];

        if (typeof state === "object" && state !== null && "pageUrl" in state) {
          return state.pageUrl;
        }

        return undefined;
      }, tabId),
    )
    .toBe(sourceUrl);

  return { source, tabId };
}

export async function openExtensionPopup(
  context: BrowserContext,
  serviceWorker: Worker,
  extensionId: string,
): Promise<Page> {
  const [popup] = await Promise.all([
    context.waitForEvent("page"),
    serviceWorker.evaluate(async (url) => {
      await chrome.tabs.create({ active: false, url });
    }, `chrome-extension://${extensionId}/src/popup.html`),
  ]);

  return popup;
}
