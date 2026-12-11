import { expect, test } from "vitest";
import { extSender, harness } from "./__mocks__/headless-track-scan-setup.ts";
import { EXT_ID, TRACK_ORIGIN } from "./__mocks__/headless-track-scan-types.ts";

const pageUrl = `${TRACK_ORIGIN}/c/sample-track/sections/10/lessons/20`;
const exportUrl = "https://assets.example/deck.pptx.PDF?download=1";

const reportedDocuments = {
  markdown: "",
  images: [],
  pdfs: [],
  diagrams: [],
  slides: [{ kind: "slides", url: exportUrl, title: "Presentation" }],
};

const recoveredDocuments = {
  pdfs: [{ kind: "pdf", url: exportUrl, filename: "deck.pptx.PDF" }],
  slides: [],
};

test("should keep a PDF reported as a slide link available for download", async () => {
  harness.reset();
  const tabId = 77;

  harness.tabs.set(tabId, { id: tabId, url: pageUrl, title: "Sample Topic" });

  const accepted = await harness.sendRuntimeMessage(
    {
      type: "page-topic-documents",
      pageUrl,
      sourceUrl: pageUrl,
      documents: reportedDocuments,
    },
    { id: EXT_ID, tab: { id: tabId }, frameId: 0, url: pageUrl },
  );

  expect(accepted?.ok).toBe(true);

  const detections = await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  );

  expect(detections).toMatchObject({ documents: recoveredDocuments });
});

test("should recover the same PDF for the saved Track scan and download plan", async () => {
  harness.reset();
  const scanId = "saved-pdf-scan";

  await harness.chromeMock.storage.session.set({
    [`track-scan:${scanId}`]: {
      id: scanId,
      title: "Sample Track",
      status: "ready",
      discovered: [
        { topicIndex: 0, title: "Presentation", documents: reportedDocuments },
      ],
    },
  });

  const scanResponse = await harness.sendRuntimeMessage(
    { type: "get-track-scan", scanId },
    extSender,
  );

  expect(scanResponse?.scan).toMatchObject({
    discovered: [{ documents: recoveredDocuments }],
  });

  const opened = await harness.sendRuntimeMessage(
    { type: "open-track-download", scanId, trackDownloadMode: "documents" },
    extSender,
  );

  expect(opened?.ok).toBe(true);

  const downloadUrl = new URL(harness.calls.tabsCreated[0].url);

  const plan = await harness.sendRuntimeMessage(
    {
      type: "take-track-download",
      trackDownloadId: downloadUrl.searchParams.get("track"),
    },
    extSender,
  );

  expect(plan?.trackDownload?.topics).toMatchObject([
    { documents: recoveredDocuments },
  ]);
});
