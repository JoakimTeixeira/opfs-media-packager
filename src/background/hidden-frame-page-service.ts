import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { collectOtherTopicStreamKeys } from "../lib/track/track-uniqueness.ts";
import type {
  HiddenFrameHandle,
  HiddenFrameObservationOptions,
  HiddenFrameTopicOutcome,
  OpenHiddenIframeOptions,
  PendingHiddenFrame,
  SubtitleTrack,
  TrackScan,
  SubtitleCandidate,
} from "./types.ts";
import type { HiddenFrameObserver } from "./hidden-frame-observer.ts";

const HIDDEN_FRAME_READY_TIMEOUT_MS = 4500;
const HIDDEN_FRAME_NAVIGATION_TIMEOUT_MS = 12000;
const HIDDEN_FRAME_DEFAULT_TIMEOUT_MS = 7500;

interface HiddenFramePageDependencies {
  readonly pendingHiddenFrameReady: Map<string, PendingHiddenFrame>;
  readonly originOfUrl: (url: string) => string;
  readonly resolveExtraSubtitle: (
    track: SubtitleCandidate,
    sourceUrl: string,
    title: string,
    tabId: number,
  ) => Promise<SubtitleTrack | null>;
  readonly isPresent: <Value>(
    value: Value | null | undefined,
  ) => value is Value;
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly createHiddenFrameObserver: (
    options: HiddenFrameObservationOptions,
  ) => HiddenFrameObserver;
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
}

async function closeHiddenProbeFrameInTab(
  sourceTabId: number,
  probeId: string,
): Promise<void> {
  await chrome.tabs
    .sendMessage(
      sourceTabId,
      { type: "close-hidden-probe-frame", probeId },
      { frameId: 0 },
    )
    .catch(() => {});
}

async function fetchFramePageHeading(
  sourceTabId: number,
  frameId: number,
  isLinkedVideo: boolean,
): Promise<string> {
  if (!isLinkedVideo) {
    return "";
  }

  return chrome.tabs
    .sendMessage(sourceTabId, { type: "get-page-heading" }, { frameId })
    .then((raw: unknown) => {
      const response = externalRecord(raw);

      return typeof response?.title === "string" ? response.title : "";
    })
    .catch(() => "");
}

async function findLinkedVideoInFrame(
  sourceTabId: number,
  frameId: number,
): Promise<string> {
  const linked = externalRecord(
    await chrome.tabs
      .sendMessage(
        sourceTabId,
        { type: "find-linked-video-in-page" },
        { frameId },
      )
      .catch(() => null),
  );

  return safeMediaUrl(linked?.url) || "";
}

async function collectDomDirectVideoInFrame(
  tabId: number,
  frameId: number,
): Promise<string> {
  const response = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "collect-direct-video" }, { frameId })
      .catch(() => null),
  );

  const url = safeMediaUrl(response?.url);

  return url && isDirectVideoUrl(url) ? url : "";
}

export function createHiddenFramePageService({
  pendingHiddenFrameReady,
  originOfUrl,
  resolveExtraSubtitle,
  isPresent,
  getTrackScan,
  createHiddenFrameObserver,
  incrementCheckedTopicCount,
}: HiddenFramePageDependencies) {
  async function openHiddenProbeFrameInTab(
    sourceTabId: number,
    url: string,
    onReady?: (frameId: number) => void,
  ): Promise<HiddenFrameHandle | null> {
    const probeId = crypto.randomUUID();

    const readyPromise = new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => {
        pendingHiddenFrameReady.delete(probeId);
        resolve(null);
      }, HIDDEN_FRAME_READY_TIMEOUT_MS);

      pendingHiddenFrameReady.set(probeId, {
        tabId: sourceTabId,
        origin: originOfUrl(url),
        resolve(readyFrameId) {
          clearTimeout(timer);
          pendingHiddenFrameReady.delete(probeId);

          if (
            typeof onReady === "function" &&
            readyFrameId !== null &&
            Number.isSafeInteger(readyFrameId) &&
            readyFrameId > 0
          ) {
            onReady(readyFrameId);
          }

          resolve(readyFrameId);
        },
      });
    });

    const opened = externalRecord(
      await chrome.tabs
        .sendMessage(
          sourceTabId,
          { type: "open-hidden-probe-frame", probeId, url },
          { frameId: 0 },
        )
        .catch(() => null),
    );

    if (!opened?.ok) {
      pendingHiddenFrameReady.delete(probeId);

      return null;
    }

    const frameId = await readyPromise;

    if (frameId === null || !Number.isSafeInteger(frameId) || frameId <= 0) {
      await closeHiddenProbeFrameInTab(sourceTabId, probeId);

      return null;
    }

    return Object.freeze({ probeId, frameId });
  }

  async function collectFrameDomSubtitles(
    sourceTabId: number,
    frameId: number,
    targetUrl: string,
    topicTitle: string,
  ): Promise<SubtitleTrack[]> {
    const domTracks = externalRecord(
      await chrome.tabs
        .sendMessage(
          sourceTabId,
          { type: "collect-page-subtitles" },
          { frameId },
        )
        .catch(() => null),
    );

    if (!Array.isArray(domTracks?.tracks) || !domTracks.tracks.length) {
      return [];
    }

    const resolved = await Promise.all(
      (domTracks.tracks as SubtitleCandidate[]).map((track) =>
        resolveExtraSubtitle(track, targetUrl, topicTitle, sourceTabId),
      ),
    );

    return resolved.filter(isPresent);
  }

  async function openAndObserveHiddenIframe(
    options: OpenHiddenIframeOptions,
  ): Promise<{
    readonly frame: HiddenFrameHandle;
    readonly outcome: HiddenFrameTopicOutcome;
  } | null> {
    const holder: { observer: HiddenFrameObserver | null } = {
      observer: null,
    };

    const scan = await getTrackScan(options.scanId);

    const excludedStreamKeys = scan
      ? collectOtherTopicStreamKeys(scan.discovered, options.topicIndex)
      : undefined;

    const frame = await openHiddenProbeFrameInTab(
      options.sourceTabId,
      options.targetUrl,
      (frameId) => {
        holder.observer = createHiddenFrameObserver({
          scanId: options.scanId,
          sourceTabId: options.sourceTabId,
          frameId,
          topicIndex: options.topicIndex,
          item: options.item,
          targetUrl: options.targetUrl,
          isLinkedVideo: options.isLinkedVideo,
          previousStreamKey: options.previousStreamKey || "",
          excludedStreamKeys,
          initialTimeoutMs: options.navigateSidebar
            ? HIDDEN_FRAME_NAVIGATION_TIMEOUT_MS
            : HIDDEN_FRAME_DEFAULT_TIMEOUT_MS,
          deferCountChecked: options.deferCountChecked,
          appendDistinctVideo: options.appendDistinctVideo,
          linkedPostMode: options.linkedPostMode,
        });
      },
    );

    if (!frame || !holder.observer) {
      return null;
    }

    const navIndex = options.item.navigationIndex;

    const shouldNavigateSidebar =
      options.navigateSidebar && !options.isLinkedVideo;

    const hasValidNavigationIndex =
      typeof navIndex === "number" &&
      Number.isSafeInteger(navIndex) &&
      navIndex >= 0;

    if (shouldNavigateSidebar && hasValidNavigationIndex) {
      const navResult = externalRecord(
        await chrome.tabs
          .sendMessage(
            options.sourceTabId,
            {
              type: "navigate-track-sidebar",
              topicIndex: navIndex,
              topicTitle: options.item.fileTitle,
              topicSection: options.item.folderPath.at(-1) || "",
            },
            { frameId: frame.frameId },
          )
          .catch(() => null),
      );

      if (navResult?.ok !== true) {
        holder.observer.abort();

        if (!options.deferCountChecked) {
          await incrementCheckedTopicCount(options.scanId);
        }
      }
    }

    const outcome = await holder.observer.promise;

    return Object.freeze({ frame, outcome });
  }

  return Object.freeze({
    openHiddenProbeFrameInTab,
    closeHiddenProbeFrameInTab,
    collectFrameDomSubtitles,
    fetchFramePageHeading,
    findLinkedVideoInFrame,
    collectDomDirectVideoInFrame,
    openAndObserveHiddenIframe,
  });
}
