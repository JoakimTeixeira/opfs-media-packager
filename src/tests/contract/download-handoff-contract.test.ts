// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleStreamDownloadClick } from "../../popup/stream-download.ts";
import { initializeDownloadRequestHandoffs } from "../../app/download-request-handoff.ts";
import { createTrackResourcePlan } from "../../lib/downloads/track-resources.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";
import {
  buildContractTrackScan,
  createHandoffBackendHarness,
  createHandoffDependencies,
  createPopupStreamControls,
  createSelectOption,
} from "../support/download-handoff-harness.ts";

const windowEventCleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of windowEventCleanups.splice(0)) {
    cleanup();
  }

  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

describe("download handoff UI to downloader contract", () => {
  it("flows popup handleStreamDownloadClick all and videos modes through open-download into initializeDownloadRequestHandoffs", async () => {
    const backend = createHandoffBackendHarness();
    const closeSpy = vi.spyOn(window, "close").mockImplementation(() => {});

    const qualityOptions = [
      {
        url: "https://media.example/720p/video.m3u8",
        label: "720p (1280×720)",
        audioUri: "https://media.example/audio/en.m3u8",
      },
      {
        url: "https://media.example/480p/video.m3u8",
        label: "480p (854×480)",
      },
    ];

    const subtitles = [
      {
        url: "https://media.example/subs/en.vtt",
        language: "en",
        label: "English",
      },
    ];

    const documents = {
      ...emptyTopicCompanionDocuments(),
      markdown: "# Companion Notes\nRead carefully.",
      pdfs: [
        {
          kind: "pdf" as const,
          url: "https://cdn.example/slides.pdf",
          filename: "slides.pdf",
        },
      ],
    };

    const popupInput = {
      stream: {
        key: "stream-1",
        url: "https://media.example/master.m3u8",
        title: "01. Architecture Contract",
        sourceUrl: "https://training.example/courses/systems/1",
        qualityOptions,
      },
      state: {
        pageUrl: "https://training.example/courses/systems/1",
        preferredQualityLabel: "720p (1280×720)",
        documents,
      },
      context: {
        list: document.createElement("div"),
        site: document.createElement("span"),
        initialPageUrl: "https://training.example/courses/systems/1",
        tabId: 19,
        userSelection: { downloadMode: null, segmentConcurrency: null },
        announce: vi.fn(),
      },
      documentsCount: 2,
      qualityOptions,
      subtitles,
    };

    await handleStreamDownloadClick({
      ...popupInput,
      controls: createPopupStreamControls(
        "all",
        "mkv",
        "6",
        "https://media.example/subs/en.vtt",
        "0",
      ),
    });

    expect(closeSpy).toHaveBeenCalledTimes(1);

    const [firstTabCall] = backend.tabsCreate.mock.calls[0] as [
      { url: string },
    ];

    const allRequestId = new URL(firstTabCall.url).searchParams.get(
      "download-request",
    );

    expect(allRequestId).toBeTruthy();

    const allAppDeps = createHandoffDependencies({
      downloadRequestId: allRequestId,
      trackDownloadId: null,
    });

    allAppDeps.elements.container.append(
      createSelectOption("mp4"),
      createSelectOption("mkv"),
    );

    allAppDeps.elements.concurrency.append(
      createSelectOption("3"),
      createSelectOption("6"),
    );

    initializeDownloadRequestHandoffs(allAppDeps);

    await vi.waitFor(() =>
      expect(allAppDeps.startDownload).toHaveBeenCalledOnce(),
    );

    expect(allAppDeps.appState.selectedQualityManifestUrl).toBe(
      "https://media.example/720p/video.m3u8",
    );

    expect(allAppDeps.appState.selectedSubtitleTrack).toEqual({
      url: "https://media.example/subs/en.vtt",
      language: "en",
      label: "English",
    });

    expect(allAppDeps.appState.singleDownloadDocuments).toEqual(
      expect.objectContaining({
        markdown: "# Companion Notes\nRead carefully.",
      }),
    );

    expect(allAppDeps.appState.sourceTabId).toBe(19);
    expect(allAppDeps.elements.container.value).toBe("mkv");
    expect(allAppDeps.elements.concurrency.value).toBe("6");
    expect(allAppDeps.applyQualityChoices).toHaveBeenCalledOnce();

    await handleStreamDownloadClick({
      ...popupInput,
      controls: createPopupStreamControls(
        "videos",
        "mp4",
        "4",
        "https://media.example/subs/en.vtt",
        "1",
      ),
    });

    const [secondTabCall] = backend.tabsCreate.mock.calls[1] as [
      { url: string },
    ];

    const videosRequestId = new URL(secondTabCall.url).searchParams.get(
      "download-request",
    );

    const videosAppDeps = createHandoffDependencies({
      downloadRequestId: videosRequestId,
      trackDownloadId: null,
    });

    initializeDownloadRequestHandoffs(videosAppDeps);

    await vi.waitFor(() =>
      expect(videosAppDeps.startDownload).toHaveBeenCalledOnce(),
    );

    expect(videosAppDeps.appState.singleDownloadDocuments).toBeNull();

    expect(videosAppDeps.appState.selectedQualityManifestUrl).toBe(
      "https://media.example/480p/video.m3u8",
    );
  });

  it("flows popup documents mode with empty URL through open-download into runSingleDocumentsHandoff", async () => {
    const backend = createHandoffBackendHarness();

    vi.spyOn(window, "close").mockImplementation(() => {});

    const documents = {
      ...emptyTopicCompanionDocuments(),
      markdown: "# Only Documents",
      diagrams: [
        {
          kind: "diagram" as const,
          url: "https://excalidraw.com/#json=1,2",
          title: "Flowchart",
        },
      ],
    };

    await handleStreamDownloadClick({
      stream: {
        key: "doc-only",
        url: "",
        title: "02. Reading Notes",
        sourceUrl: "https://training.example/courses/systems/2",
      },
      state: {
        pageUrl: "https://training.example/courses/systems/2",
        preferredQualityLabel: "",
        documents,
      },
      context: {
        list: document.createElement("div"),
        site: document.createElement("span"),
        initialPageUrl: "https://training.example/courses/systems/2",
        tabId: 21,
        userSelection: { downloadMode: null, segmentConcurrency: null },
        announce: vi.fn(),
      },
      documentsCount: 2,
      qualityOptions: [],
      subtitles: [],
      controls: createPopupStreamControls("documents", "mp4", "3", ""),
    });

    const [createdTab] = backend.tabsCreate.mock.calls[0] as [{ url: string }];

    const downloadRequestId = new URL(createdTab.url).searchParams.get(
      "download-request",
    );

    const stored = backend.sessionStorage.data.get(
      `download-request:${downloadRequestId}`,
    ) as { downloadMode: string; url: string };

    expect(stored.downloadMode).toBe("documents");
    expect(stored.url).toBe("");

    const appDeps = createHandoffDependencies({
      downloadRequestId,
      trackDownloadId: null,
    });

    initializeDownloadRequestHandoffs(appDeps);

    await vi.waitFor(() =>
      expect(appDeps.runSingleDocumentsHandoff).toHaveBeenCalledOnce(),
    );

    expect(appDeps.appState.singleDownloadDocuments).toEqual(
      expect.objectContaining({ markdown: "# Only Documents" }),
    );

    expect(appDeps.analyze).not.toHaveBeenCalled();
    expect(appDeps.startDownload).not.toHaveBeenCalled();
  });

  it("connects src/track.ts UI controls through open-track-download into initializeDownloadRequestHandoffs and createTrackResourcePlan", async () => {
    const backend = createHandoffBackendHarness();
    const scanId = "track-scan-contract-1";

    const scan = buildContractTrackScan(scanId);

    await backend.trackScanStore.setTrackScan(scan);

    const markup = readFileSync("src/track.html", "utf8");

    document.body.innerHTML = markup
      .slice(markup.indexOf("<body>") + 6, markup.indexOf("</body>"))
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gu, "");

    history.replaceState(null, "", `/track.html?scan=${scanId}`);

    const addListenerSpy = vi.spyOn(globalThis, "addEventListener");

    windowEventCleanups.push(() => {
      for (const [eventType, listener] of addListenerSpy.mock.calls) {
        if (listener) {
          globalThis.removeEventListener(eventType, listener);
        }
      }
    });

    vi.stubGlobal(
      "Option",
      function createOption(label: string, value: string) {
        const option = document.createElement("option");

        option.textContent = label;
        option.value = value;

        return option;
      },
    );

    vi.resetModules();
    await import("../../track.ts");

    const qualitySelect =
      document.querySelector<HTMLSelectElement>("#track-quality")!;

    const formatSelect = document.querySelector<HTMLSelectElement>("#format")!;

    qualitySelect.value = "720";
    formatSelect.value = "mkv";
    document.querySelector<HTMLButtonElement>("#download-all")?.click();

    await vi.waitFor(() =>
      expect(backend.tabsCreate).toHaveBeenCalledWith({
        url: expect.stringMatching(/src\/index\.html\?track=/),
      }),
    );

    const [createdTab] = backend.tabsCreate.mock.calls[0] as [{ url: string }];

    const trackDownloadId = new URL(createdTab.url).searchParams.get("track");

    expect(trackDownloadId).toBeTruthy();

    const appDeps = createHandoffDependencies({
      downloadRequestId: null,
      trackDownloadId,
    });

    initializeDownloadRequestHandoffs(appDeps);

    await vi.waitFor(() =>
      expect(appDeps.runTrackDownloads).toHaveBeenCalledOnce(),
    );

    const plan = appDeps.appState.activeTrackDownload!;

    expect(plan).toMatchObject({
      title: "Architecture Track",
      trackDownloadMode: "all",
      outputFormat: "mkv",
      trackQualityPreference: "720",
      subtitleDownloadPreference: "include",
    });

    expect(plan.topics?.[0]?.trackTopic).toEqual(scan.topics[0]);
    expect(plan.topics?.[1]?.trackTopic).toEqual(scan.topics[1]);

    const resourcePlan = createTrackResourcePlan(plan.topics || [], {
      mode: "all",
      includeSubtitles: true,
    });

    expect(resourcePlan.map((entry) => entry.kind)).toEqual([
      "video",
      "subtitle",
      "markdown",
      "video",
    ]);
  });
});
