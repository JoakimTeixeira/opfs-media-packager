import { icon } from "../lib/shared/icons.ts";
import { node } from "./dom.ts";
import { sendOpenDownload } from "./download.ts";
import type { PopupRenderContext, PopupState } from "./types.ts";

function documentSummaryText(
  documentSummary: readonly string[],
  documentCount: number,
): string {
  if (documentSummary.length > 0) {
    return documentSummary.join(" · ");
  }

  const noun = documentCount === 1 ? "document" : "documents";

  return `${documentCount} companion ${noun}`;
}

export function renderDocumentsOnlyRow(
  state: PopupState,
  documentCount: number,
  documentSummary: readonly string[],
  context: PopupRenderContext,
): HTMLElement {
  const { initialPageUrl, tabId, announce } = context;
  const row = document.createElement("article");

  row.className = "item";
  const header = document.createElement("div");

  header.className = "stream-header";
  header.append(node("span", "DOCS", "badge"));
  const documentTitleContainer = document.createElement("div");

  documentTitleContainer.className = "copy";
  const titleText = state.pageTitle || "Companion documents";

  documentTitleContainer.append(
    node("div", titleText, "title"),
    node("div", documentSummaryText(documentSummary, documentCount), "host"),
  );

  header.append(documentTitleContainer);
  const button = node("button", "Download documents", "download");

  button.prepend(icon("download", ["icon"]));

  button.addEventListener("click", async () => {
    button.disabled = true;

    await chrome.storage.local.set({ trackDownloadMode: "documents" });

    await sendOpenDownload(
      {
        url: "",
        selectedQualityUrl: "",
        title: titleText,
        sourceUrl: state.pageUrl || initialPageUrl,
        sourceTabId: tabId,
        downloadMode: "documents",
        documents: state.documents,
        autoStart: true,
      },
      button,
      "Could not open the companion documents download. Refresh the page and try again.",
      announce,
    );
  });

  const controls = document.createElement("div");

  controls.className = "controls";
  controls.append(button);
  row.append(header, controls);

  return row;
}
