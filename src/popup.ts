import type { ExternalValue } from "../lib/security/external-values.ts";
import type { TrackOutline } from "../lib/track/track-plan.ts";
import {
  countTopicCompanionDocuments,
  summarizeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import {
  DEFAULT_OUTPUT_FORMAT,
  DEFAULT_TRACK_DOWNLOAD_MODE,
  OUTPUT_FORMAT_OPTIONS,
  SEGMENT_CONCURRENCY_OPTIONS,
  TRACK_DOWNLOAD_MODE_OPTIONS,
  outputFormatOrDefault,
  renderPreferenceOptions,
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import { DEFAULT_SEGMENT_CONCURRENCY } from "../lib/downloads/segments.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import { icon } from "../lib/shared/icons.ts";
import { mergeDetectedStreams } from "../lib/media/stream-collection.ts";
import {
  uniqueKnownSubtitleTracks,
  type KnownSubtitleTrack,
  type SubtitleTrackCandidate,
} from "../lib/subtitles/subtitle-tracks.ts";

interface DetectedStream {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  readonly kind?: string;
  readonly sourceUrl?: string;
  readonly subtitles?: readonly SubtitleTrackCandidate[];
  readonly qualityOptions?: readonly VideoQualityOption[];
}

interface PopupState {
  readonly streams?: readonly DetectedStream[];
  readonly subtitles?: readonly SubtitleTrackCandidate[];
  readonly documents?: TopicCompanionDocuments | null;
  readonly trackOutline?: TrackOutline | null;
  readonly pageTitle?: string;
  readonly pageUrl?: string;
  readonly preferredOutput?: string;
  readonly preferredDownloadMode?: TrackDownloadMode;
  readonly preferredSegmentConcurrency?: number;
  readonly preferredQualityLabel: string;
}

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) throw new Error(`Missing required element: ${selector}`);

  return element;
}

const list = requireElement<HTMLElement>("#list");
const site = requireElement<HTMLElement>("#site");
const clear = requireElement<HTMLButtonElement>("#clear");
const popupStatus = requireElement<HTMLElement>("#popup-status");

const userSelection: {
  downloadMode: TrackDownloadMode | null;
  segmentConcurrency: number | null;
} = {
  downloadMode: null,
  segmentConcurrency: null,
};

const [tab] = await chrome.tabs.query({
  active: true,
  lastFocusedWindow: true,
});

const tabId = tab?.id ?? null;
const initialPageUrl = tab?.url || "";
const popupRefresh = { sequence: 0 };

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  content: string,
  className = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);

  element.textContent = content;
  element.className = className;

  return element;
}

function subtitleChoices(
  stream: DetectedStream,
  pageSubtitles: readonly SubtitleTrackCandidate[] | undefined,
): KnownSubtitleTrack[] {
  return uniqueKnownSubtitleTracks(stream.subtitles || [], pageSubtitles || []);
}

function announce(value: string): void {
  popupStatus.textContent = value;
}

function uniqueStreams(streams: readonly DetectedStream[]): DetectedStream[] {
  return mergeDetectedStreams(streams);
}

function preferredQualityIndex(
  qualityOptions: readonly VideoQualityOption[],
  preference: string,
): number {
  const index = qualityOptions.findIndex(
    (qualityOption) => qualityOption.label === preference,
  );

  return index < 0 ? 0 : index;
}

async function sendOpenDownload(
  downloadPayload: Record<string, ExternalValue>,
  button: HTMLButtonElement,
  failureMessage: string,
): Promise<void> {
  const result = (await chrome.runtime
    .sendMessage({
      type: "open-download",
      download: downloadPayload,
    })
    .catch(() => ({ ok: false }))) as
    { ok?: boolean; error?: string } | undefined;

  if (!result?.ok) {
    button.disabled = false;
    announce(failureMessage);

    return;
  }

  window.close();
}

function renderDocumentsOnlyRow(
  state: PopupState,
  documentsCount: number,
  documentSummary: readonly string[],
): HTMLElement {
  const row = document.createElement("article");

  row.className = "item";
  const header = document.createElement("div");

  header.className = "stream-header";
  header.append(node("span", "DOCS", "badge"));
  const copy = document.createElement("div");

  copy.className = "copy";
  const titleText = state.pageTitle || "Companion documents";

  copy.append(
    node("div", titleText, "title"),
    node(
      "div",
      documentSummary.length
        ? documentSummary.join(" · ")
        : `${documentsCount} companion document${documentsCount === 1 ? "" : "s"}`,
      "host",
    ),
  );

  header.append(copy);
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
    );
  });

  const controls = document.createElement("div");

  controls.className = "controls";
  controls.append(button);
  row.append(header, controls);

  return row;
}

function render(state: PopupState): void {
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
        renderDocumentsOnlyRow(state, documentsCount, documentSummary),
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

    qualityOptions.forEach((qualityOption, index) => {
      quality.append(new Option(qualityOption.label, String(index)));
    });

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

    subtitles.forEach((track) => {
      subtitle.append(new Option(track.language, track.url));
    });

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

    SEGMENT_CONCURRENCY_OPTIONS.forEach((option) => {
      concurrency.append(new Option(`Parallel: ${option.label}`, option.value));
    });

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

      if (selectedMode !== "documents" && !qualityOption) return;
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
      );
    });

    const controls = document.createElement("div");

    controls.className = "controls";

    if (downloadMode) controls.append(downloadMode);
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

site.textContent = initialPageUrl
  ? new URL(initialPageUrl).host
  : "Current tab";

async function refreshPopup(): Promise<void> {
  if (!tabId) return;

  const sequence = ++popupRefresh.sequence;

  const [state, settings] = await Promise.all([
    chrome.runtime.sendMessage({
      type: "list-detections",
      tabId,
    }) as Promise<Partial<PopupState> | null>,
    chrome.storage.local.get({
      preferredOutput: DEFAULT_OUTPUT_FORMAT,
      trackDownloadMode: DEFAULT_TRACK_DOWNLOAD_MODE,
      segmentConcurrency: DEFAULT_SEGMENT_CONCURRENCY,
      preferredQualityLabel: "",
      renditionPreference: "",
      qualityPreference: "",
    }),
  ]);

  if (!state || sequence !== popupRefresh.sequence) return;

  const legacyQualityPreference = String(settings.qualityPreference || "");

  // Earlier releases used the two names below. Save their value under the
  // current key after the popup reads it.
  const preferredQualityLabel =
    String(settings.preferredQualityLabel || "") ||
    String(settings.renditionPreference || "") ||
    legacyQualityPreference;

  if (!settings.preferredQualityLabel && preferredQualityLabel) {
    chrome.storage.local.set({ preferredQualityLabel });
  }

  render({
    ...state,
    pageUrl: state.pageUrl || initialPageUrl,
    preferredOutput: String(settings.preferredOutput || DEFAULT_OUTPUT_FORMAT),
    preferredDownloadMode:
      userSelection.downloadMode ??
      trackDownloadModeOrDefault(settings.trackDownloadMode),
    preferredSegmentConcurrency:
      userSelection.segmentConcurrency ??
      segmentConcurrencyOrDefault(settings.segmentConcurrency),
    preferredQualityLabel,
  });
}

window.addEventListener("error", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

window.addEventListener("unhandledrejection", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

if (tabId) {
  await chrome.tabs
    .sendMessage(tabId, { type: "collect-track-outline" })
    .catch(() => {});

  await refreshPopup().catch(() =>
    announce("Could not load detected streams. Reopen the popup to retry."),
  );

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, 400);

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, 1500);
}

if (tabId && chrome.storage.onChanged?.addListener) {
  const expectedOutlineKey = `track-outline:${tabId}`;
  const expectedStateKey = `detections:${tabId}`;

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === "session" &&
      (Object.hasOwn(changes, expectedOutlineKey) ||
        Object.hasOwn(changes, expectedStateKey))
    ) {
      refreshPopup().catch(() => {});
    }
  });
}

clear.addEventListener("click", async () => {
  if (!tabId) return;
  await chrome.runtime.sendMessage({ type: "clear-detections", tabId });
  await refreshPopup();
});
