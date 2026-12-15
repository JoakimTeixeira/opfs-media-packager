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
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import { icon } from "../lib/shared/icons.ts";
import { sendOpenDownload } from "./download.ts";
import { renderDocumentsOnlyRow } from "./documents.ts";
import { node } from "./dom.ts";
import {
  preferredQualityIndex,
  subtitleChoices,
  uniqueStreams,
} from "./stream-options.ts";
import type { PopupRenderContext, PopupState } from "./types.ts";

export function renderPopup(
  state: PopupState,
  context: PopupRenderContext,
): void {
  const { list, site, initialPageUrl, tabId, userSelection, announce } =
    context;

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

  streams.forEach((stream) => {
    const row = document.createElement("article");

    row.className = "item";
    const header = document.createElement("div");

    header.className = "stream-header";
    header.append(node("span", "HLS", "badge"));
    const copy = document.createElement("div");

    copy.className = "copy";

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

    header.append(copy);
    const copyUrl = node("button", "", "icon-button");

    copyUrl.type = "button";
    copyUrl.title = "Copy M3U8 URL";
    copyUrl.setAttribute("aria-label", "Copy M3U8 URL");
    copyUrl.append(icon("copy", ["icon"]));

    copyUrl.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(stream.url);
        copyUrl.classList.add("copied");
        copyUrl.title = "Copied";
        copyUrl.setAttribute("aria-label", "M3U8 URL copied");
        copyUrl.replaceChildren(icon("check", ["icon"]));
        announce("M3U8 URL copied.");

        setTimeout(() => {
          copyUrl.classList.remove("copied");
          copyUrl.title = "Copy M3U8 URL";
          copyUrl.setAttribute("aria-label", "Copy M3U8 URL");
          copyUrl.replaceChildren(icon("copy", ["icon"]));
        }, 1600);
      } catch {
        announce("Could not copy the M3U8 URL. Try again.");
      }
    });

    header.append(copyUrl);
    row.append(header);

    const qualityOptions = (stream.qualityOptions || []).filter(
      (qualityOption) => /^\d{3,4}p(?:\s|\(|$)/i.test(qualityOption.label),
    );

    const quality = document.createElement("select");

    quality.className = "quality";
    quality.setAttribute("aria-label", "Video quality");

    for (const [index, qualityOption] of qualityOptions.entries()) {
      quality.append(new Option(qualityOption.label, String(index)));
    }

    quality.value = String(
      preferredQualityIndex(qualityOptions, state.preferredQualityLabel),
    );

    if (!qualityOptions.length) {
      quality.append(new Option("Quality options still loading…", ""));
    }

    const subtitles = subtitleChoices(stream, state.subtitles);
    const subtitle = document.createElement("select");

    subtitle.className = "subtitle";
    subtitle.setAttribute("aria-label", "Subtitle language");

    for (const track of subtitles) {
      subtitle.append(new Option(track.language, track.url));
    }

    subtitle.append(new Option("No subtitle", ""));
    subtitle.value = subtitles[0]?.url || "";
    const output = document.createElement("select");

    output.className = "output";
    output.setAttribute("aria-label", "Output format");
    renderPreferenceOptions(output, OUTPUT_FORMAT_OPTIONS);
    output.value = outputFormatOrDefault(state.preferredOutput);

    const concurrency = document.createElement("select");

    concurrency.className = "concurrency";
    concurrency.setAttribute("aria-label", "Parallel segments");

    for (const option of SEGMENT_CONCURRENCY_OPTIONS) {
      concurrency.append(new Option(`Parallel: ${option.label}`, option.value));
    }

    concurrency.value = String(
      segmentConcurrencyOrDefault(state.preferredSegmentConcurrency),
    );

    const downloadMode =
      documentsCount > 0 ? document.createElement("select") : null;

    if (downloadMode) {
      downloadMode.className = "download-mode";
      downloadMode.setAttribute("aria-label", "What to download");
      renderPreferenceOptions(downloadMode, TRACK_DOWNLOAD_MODE_OPTIONS);

      downloadMode.value = trackDownloadModeOrDefault(
        state.preferredDownloadMode,
      );
    }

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
      const selectedMode: TrackDownloadMode = downloadMode
        ? trackDownloadModeOrDefault(downloadMode.value)
        : "all";

      const qualityOption = qualityOptions[Number(quality.value)] || null;

      if (selectedMode !== "documents" && !qualityOption) {
        return;
      }

      button.disabled = true;

      const track =
        selectedMode === "documents"
          ? null
          : subtitles.find((item) => item.url === subtitle.value) || null;

      const selectedConcurrency = segmentConcurrencyOrDefault(
        Number(concurrency.value),
      );

      await chrome.storage.local.set({
        ...(downloadMode ? { trackDownloadMode: selectedMode } : {}),
        ...(selectedMode !== "documents" && qualityOption
          ? {
              preferredOutput: output.value,
              preferredQualityLabel: qualityOption.label,
              segmentConcurrency: selectedConcurrency,
            }
          : {}),
      });

      await sendOpenDownload(
        {
          url: selectedMode === "documents" ? "" : qualityOption?.url || "",
          title: stream.title,
          // Detection state can outlive a player navigation. The current tab
          // is the signed-in page that the user explicitly opened this popup
          // from, so it is the authoritative authorization context.
          sourceUrl: state.pageUrl || initialPageUrl || stream.sourceUrl,
          sourceTabId: tabId,
          selectedQualityUrl:
            selectedMode === "documents" ? "" : qualityOption?.url || "",
          selectedLabel:
            selectedMode === "documents" ? "" : qualityOption?.label || "",
          qualityOptions: selectedMode === "documents" ? [] : qualityOptions,
          subtitle: track,
          downloadMode: selectedMode,
          segmentConcurrency: selectedConcurrency,
          ...(selectedMode !== "videos" && documentsCount > 0
            ? { documents: state.documents }
            : {}),
          outputFormat: output.value,
          autoStart: true,
        },
        button,
        "Could not open the download. Refresh the video page and try again.",
        announce,
      );
    });

    const controls = document.createElement("div");

    controls.className = "controls";

    if (downloadMode) {
      controls.append(downloadMode);
    }

    controls.append(quality, subtitle, output, concurrency, button);
    row.append(header);
    row.append(controls);
    streamList.append(row);
  });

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
