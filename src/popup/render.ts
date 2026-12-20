import {
  countTopicCompanionDocuments,
  summarizeTopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import {
  OUTPUT_FORMAT_OPTIONS,
  SEGMENT_CONCURRENCY_OPTIONS,
  TRACK_DOWNLOAD_MODE_OPTIONS,
  outputFormatOrDefault,
  renderPreferenceOptions,
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
} from "../lib/downloads/download-preferences.ts";
import { icon } from "../lib/shared/icons.ts";
import { renderDocumentsOnlyRow } from "./documents.ts";
import { handleStreamDownloadClick } from "./stream-download.ts";
import { node } from "./dom.ts";
import {
  preferredQualityIndex,
  subtitleChoices,
  uniqueStreams,
} from "./stream-options.ts";
import type {
  DetectedStream,
  PopupRenderContext,
  PopupState,
} from "./types.ts";

const COPY_STREAM_URL_LABEL = "Copy M3U8 URL";
const ARIA_LABEL_ATTRIBUTE = "aria-label";
const COPY_FEEDBACK_RESET_DELAY_MS = 1600;

function createCopyStreamUrlButton(
  streamUrl: string,
  announce: PopupRenderContext["announce"],
): HTMLButtonElement {
  const copyUrl = node("button", "", "icon-button");

  copyUrl.type = "button";
  copyUrl.title = COPY_STREAM_URL_LABEL;
  copyUrl.setAttribute(ARIA_LABEL_ATTRIBUTE, COPY_STREAM_URL_LABEL);
  copyUrl.append(icon("copy", ["icon"]));

  copyUrl.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(streamUrl);
      copyUrl.classList.add("copied");
      copyUrl.title = "Copied";
      copyUrl.setAttribute(ARIA_LABEL_ATTRIBUTE, "M3U8 URL copied");
      copyUrl.replaceChildren(icon("check", ["icon"]));
      announce("M3U8 URL copied.");

      setTimeout(() => {
        copyUrl.classList.remove("copied");
        copyUrl.title = COPY_STREAM_URL_LABEL;
        copyUrl.setAttribute(ARIA_LABEL_ATTRIBUTE, COPY_STREAM_URL_LABEL);
        copyUrl.replaceChildren(icon("copy", ["icon"]));
      }, COPY_FEEDBACK_RESET_DELAY_MS);
    } catch {
      announce("Could not copy the M3U8 URL. Try again.");
    }
  });

  return copyUrl;
}

function createStreamHeader(
  stream: DetectedStream,
  documentSummary: readonly string[],
  announce: PopupRenderContext["announce"],
): HTMLElement {
  const header = node("div", "", "stream-header");
  const copy = node("div", "", "copy");

  header.append(node("span", "HLS", "badge"));

  copy.append(
    node("div", stream.title, "title"),
    node(
      "div",
      documentSummary.length
        ? `Detected stream · ${documentSummary.join(" · ")}`
        : "Detected stream",
      "host",
    ),
  );

  header.append(copy, createCopyStreamUrlButton(stream.url, announce));

  return header;
}

function createQualitySelect(
  qualityOptions: readonly NonNullable<
    DetectedStream["qualityOptions"]
  >[number][],
  preferredQualityLabel: PopupState["preferredQualityLabel"],
): HTMLSelectElement {
  const quality = document.createElement("select");

  quality.className = "quality";
  quality.setAttribute(ARIA_LABEL_ATTRIBUTE, "Video quality");

  for (const [index, option] of qualityOptions.entries()) {
    quality.append(new Option(option.label, String(index)));
  }

  quality.value = String(
    preferredQualityIndex(qualityOptions, preferredQualityLabel),
  );

  if (!qualityOptions.length) {
    quality.append(new Option("Quality options still loading…", ""));
  }

  return quality;
}

function createSubtitleSelect(
  subtitles: ReturnType<typeof subtitleChoices>,
): HTMLSelectElement {
  const subtitle = document.createElement("select");

  subtitle.className = "subtitle";
  subtitle.setAttribute(ARIA_LABEL_ATTRIBUTE, "Subtitle language");

  for (const track of subtitles) {
    subtitle.append(new Option(track.language, track.url));
  }

  subtitle.append(new Option("No subtitle", ""));
  subtitle.value = subtitles[0]?.url || "";

  return subtitle;
}

function createOutputFormatSelect(
  preferredOutput: PopupState["preferredOutput"],
): HTMLSelectElement {
  const output = document.createElement("select");

  output.className = "output";
  output.setAttribute(ARIA_LABEL_ATTRIBUTE, "Output format");
  renderPreferenceOptions(output, OUTPUT_FORMAT_OPTIONS);
  output.value = outputFormatOrDefault(preferredOutput);

  return output;
}

function createConcurrencySelect(
  preferredSegmentConcurrency: PopupState["preferredSegmentConcurrency"],
): HTMLSelectElement {
  const concurrency = document.createElement("select");

  concurrency.className = "concurrency";
  concurrency.setAttribute(ARIA_LABEL_ATTRIBUTE, "Parallel segments");

  for (const option of SEGMENT_CONCURRENCY_OPTIONS) {
    concurrency.append(new Option(`Parallel: ${option.label}`, option.value));
  }

  concurrency.value = String(
    segmentConcurrencyOrDefault(preferredSegmentConcurrency),
  );

  return concurrency;
}

function createDownloadModeSelect(
  documentsCount: number,
  preferredDownloadMode: PopupState["preferredDownloadMode"],
): HTMLSelectElement | null {
  if (documentsCount <= 0) {
    return null;
  }

  const downloadMode = document.createElement("select");

  downloadMode.className = "download-mode";
  downloadMode.setAttribute(ARIA_LABEL_ATTRIBUTE, "What to download");
  renderPreferenceOptions(downloadMode, TRACK_DOWNLOAD_MODE_OPTIONS);
  downloadMode.value = trackDownloadModeOrDefault(preferredDownloadMode);

  return downloadMode;
}

function renderStreamRow(
  stream: DetectedStream,
  state: PopupState,
  context: PopupRenderContext,
  documentsCount: number,
  documentSummary: readonly string[],
): HTMLElement {
  const { initialPageUrl, userSelection, announce } = context;
  const row = document.createElement("article");

  row.className = "item";
  row.append(createStreamHeader(stream, documentSummary, announce));

  const qualityOptions = (stream.qualityOptions || []).filter((qualityOption) =>
    /^\d{3,4}p(?:\s|\(|$)/i.test(qualityOption.label),
  );

  const subtitles = subtitleChoices(stream, state.subtitles);

  const quality = createQualitySelect(
    qualityOptions,
    state.preferredQualityLabel,
  );

  const subtitle = createSubtitleSelect(subtitles);
  const output = createOutputFormatSelect(state.preferredOutput);

  const concurrency = createConcurrencySelect(
    state.preferredSegmentConcurrency,
  );

  const downloadMode = createDownloadModeSelect(
    documentsCount,
    state.preferredDownloadMode,
  );

  const button = node("button", "Download", "download");

  button.prepend(icon("download", ["icon"]));

  const syncModeControls = (): void => {
    const documentsOnly = downloadMode?.value === "documents";

    quality.disabled = documentsOnly || !qualityOptions.length;
    subtitle.disabled = documentsOnly;
    output.disabled = documentsOnly;
    concurrency.disabled = documentsOnly;
    button.disabled = documentsOnly ? false : !qualityOptions.length;
  };

  syncModeControls();

  concurrency.addEventListener("change", () => {
    const nextConcurrency = segmentConcurrencyOrDefault(
      Number(concurrency.value),
    );

    userSelection.segmentConcurrency = nextConcurrency;

    chrome.storage.local
      .set({ segmentConcurrency: nextConcurrency })
      .catch(() => {});
  });

  downloadMode?.addEventListener("change", () => {
    const nextMode = trackDownloadModeOrDefault(downloadMode.value);

    userSelection.downloadMode = nextMode;
    chrome.storage.local.set({ trackDownloadMode: nextMode }).catch(() => {});
    syncModeControls();
  });

  button.addEventListener("click", async () => {
    await handleStreamDownloadClick({
      stream,
      state: { ...state, pageUrl: state.pageUrl || initialPageUrl },
      context,
      documentsCount,
      qualityOptions,
      subtitles,
      controls: {
        button,
        downloadMode,
        quality,
        subtitle,
        output,
        concurrency,
      },
    });
  });

  const controls = document.createElement("div");

  controls.className = "controls";

  if (downloadMode) {
    controls.append(downloadMode);
  }

  controls.append(quality, subtitle, output, concurrency, button);
  row.append(controls);

  return row;
}

export function renderPopup(
  state: PopupState,
  context: PopupRenderContext,
): void {
  const { list, site, tabId, announce } = context;

  site.textContent = state.pageUrl
    ? new URL(state.pageUrl).host
    : "Current tab";

  list.replaceChildren();
  const streams = uniqueStreams(state.streams || []);
  const trackDetected = Boolean(state.trackOutline?.topics?.length);
  const documentsCount = countTopicCompanionDocuments(state.documents);
  const documentSummary = summarizeTopicCompanionDocuments(state.documents);

  if (trackDetected && state.trackOutline) {
    const trackOutline = state.trackOutline;
    const trackCard = document.createElement("article");

    trackCard.className = "track-card";
    const copy = document.createElement("div");

    copy.append(
      node("div", trackOutline.title, "track-title"),
      node(
        "div",
        `${trackOutline.topics.length} topics ready to scan`,
        "track-copy",
      ),
    );

    const scan = node("button", "Scan", "scan");

    scan.prepend(icon("scan", ["icon"]));

    scan.addEventListener("click", async () => {
      scan.disabled = true;

      const result = (await chrome.runtime
        .sendMessage({
          type: "start-track-scan",
          outline: trackOutline,
          sourceTabId: tabId,
        })
        .catch(() => ({ ok: false }))) as
        { ok?: boolean; error?: string } | undefined;

      if (!result?.ok) {
        scan.disabled = false;

        scan.replaceChildren(
          icon("scan", ["icon"]),
          document.createTextNode("Try again"),
        );

        announce(
          "The track scan could not start. Refresh the source page and try again.",
        );

        return;
      }

      window.close();
    });

    trackCard.append(copy, scan);
    list.append(trackCard);
  }

  if (!streams.length) {
    if (documentsCount > 0) {
      list.append(
        renderDocumentsOnlyRow(state, documentsCount, documentSummary, context),
      );

      return;
    }

    if (!trackDetected) {
      list.append(
        node("p", "No HLS manifest detected in this tab yet.", "empty"),
      );
    }

    return;
  }

  const streamList = trackDetected ? document.createElement("div") : list;

  for (const stream of streams) {
    streamList.append(
      renderStreamRow(stream, state, context, documentsCount, documentSummary),
    );
  }

  if (trackDetected) {
    const currentStreams = document.createElement("details");

    currentStreams.className = "current-streams";
    const summary = document.createElement("summary");

    summary.textContent = `Streams on this page (${streams.length})`;
    currentStreams.append(summary, streamList);
    currentStreams.open = true;
    list.append(currentStreams);
  }
}
