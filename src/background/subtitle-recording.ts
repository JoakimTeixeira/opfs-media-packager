import { externalRecord } from "../lib/security/external-values.ts";
import { knownSubtitleTracksFromPage } from "../lib/security/page-subtitles.ts";
import type {
  HiddenFrameProbe,
  SubtitleCandidate,
  SubtitleTrack,
  TabDetectionState,
} from "./types.ts";

const MAX_STORED_SUBTITLE_TRACKS = 20;
const HTTP_SUCCESS_STATUS_MINIMUM = 200;
const HTTP_CLIENT_ERROR_STATUS_MINIMUM = 400;

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

interface SubtitleRecordingDependencies {
  readonly getState: (tabId: number) => Promise<TabDetectionState>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
  readonly enqueueDetection: <T>(task: () => Promise<T>) => Promise<T>;
  readonly hiddenFrameProbes: Map<string, HiddenFrameProbe>;
  readonly hiddenFrameKey: (tabId: number, frameId: number) => string;
  readonly resolveHiddenFrameProbe: (
    tabId: number,
    frameId: number,
    parentFrameId: number,
  ) => HiddenFrameProbe | null;
  readonly resolveExtraSubtitle: (
    candidate: SubtitleCandidate,
    sourceUrl: string,
    topicTitle: string,
    tabId: number,
  ) => Promise<SubtitleTrack | null>;
  readonly inspectSubtitle: (
    url: string,
    tabTitle: string,
    pageUrl: string,
    tabId: number,
  ) => Promise<{
    readonly resolvedUrl?: string;
    readonly language: string;
  } | null>;
  readonly storeProbeSubtitles: (
    tabId: number,
    tracks: readonly SubtitleTrack[],
  ) => Promise<void>;
  readonly isSubtitleUrl: (url: string) => boolean;
}

async function recordHiddenFrameSubtitle(
  details: chrome.webRequest.OnCompletedDetails,
  frameProbe: HiddenFrameProbe,
  resolveExtraSubtitle: SubtitleRecordingDependencies["resolveExtraSubtitle"],
): Promise<void> {
  const frameSubtitleTrack = await resolveExtraSubtitle(
    details.url,
    frameProbe.sourceUrl,
    frameProbe.topicTitle,
    details.tabId,
  );

  if (frameSubtitleTrack) {
    frameProbe.onSubtitles([frameSubtitleTrack]);
  }
}

async function recordTabSubtitle(
  details: chrome.webRequest.OnCompletedDetails,
  dependencies: Pick<
    SubtitleRecordingDependencies,
    "getState" | "inspectSubtitle" | "storeProbeSubtitles"
  > & {
    readonly mergeSubtitlesIntoTabState: (
      tabId: number,
      pageUrl: string,
      tracks: readonly SubtitleTrack[],
    ) => Promise<SubtitleTrack[]>;
  },
): Promise<void> {
  const tab = await chrome.tabs.get(details.tabId).catch(() => null);
  const currentState = await dependencies.getState(details.tabId);

  if (
    currentState.pageUrl === (tab?.url || "") &&
    currentState.subtitles.some((item) => item.url === details.url)
  ) {
    return;
  }

  const subtitle = await dependencies.inspectSubtitle(
    details.url,
    tab?.title || "",
    tab?.url || "",
    details.tabId,
  );

  if (!subtitle) {
    return;
  }

  const resolvedUrl = subtitle.resolvedUrl || details.url;
  const filename = new URL(resolvedUrl).pathname.split("/").pop() || "";

  const track: SubtitleTrack = Object.freeze({
    url: resolvedUrl,
    label: filename,
    language: subtitle.language,
  });

  await dependencies.mergeSubtitlesIntoTabState(details.tabId, tab?.url || "", [
    track,
  ]);

  await dependencies.storeProbeSubtitles(details.tabId, [track]);
}

export function createSubtitleRecordingService({
  getState,
  setState,
  enqueueDetection,
  hiddenFrameProbes,
  hiddenFrameKey,
  resolveHiddenFrameProbe,
  resolveExtraSubtitle,
  inspectSubtitle,
  storeProbeSubtitles,
  isSubtitleUrl,
}: SubtitleRecordingDependencies) {
  async function mergeSubtitlesIntoTabState(
    tabId: number,
    pageUrl: string,
    tracks: readonly SubtitleTrack[],
  ): Promise<SubtitleTrack[]> {
    if (!tracks.length) {
      return [];
    }

    return enqueueDetection(async () => {
      if (pageUrl) {
        const currentTab = await chrome.tabs.get(tabId).catch(() => null);

        if (currentTab?.url !== pageUrl) {
          return [];
        }
      }

      const state = await getState(tabId);

      if (pageUrl && state.pageUrl && pageUrl !== state.pageUrl) {
        return [];
      }

      const existingUrls = new Set(state.subtitles.map((track) => track.url));
      const newTracks = tracks.filter((track) => !existingUrls.has(track.url));

      const updatedSubtitles = [...newTracks, ...state.subtitles].slice(
        0,
        MAX_STORED_SUBTITLE_TRACKS,
      );

      if (newTracks.length) {
        await setState(tabId, {
          ...state,
          pageUrl: state.pageUrl || pageUrl,
          subtitles: updatedSubtitles,
        });
      }

      return updatedSubtitles;
    });
  }

  async function recordSubtitle(
    details: chrome.webRequest.OnCompletedDetails,
  ): Promise<void> {
    if (
      details.tabId < 0 ||
      details.statusCode < HTTP_SUCCESS_STATUS_MINIMUM ||
      details.statusCode >= HTTP_CLIENT_ERROR_STATUS_MINIMUM ||
      !isSubtitleUrl(details.url)
    ) {
      return;
    }

    const frameProbe = resolveHiddenFrameProbe(
      details.tabId,
      details.frameId,
      details.parentFrameId,
    );

    if (frameProbe) {
      await recordHiddenFrameSubtitle(
        details,
        frameProbe,
        resolveExtraSubtitle,
      );

      return;
    }

    await recordTabSubtitle(details, {
      getState,
      inspectSubtitle,
      mergeSubtitlesIntoTabState,
      storeProbeSubtitles,
    });
  }

  async function recordPageSubtitles(
    tabId: number,
    reported: unknown,
    frameId = 0,
  ): Promise<void> {
    const frameProbe = hiddenFrameProbes.get(hiddenFrameKey(tabId, frameId));

    if (frameProbe) {
      const frameResolvedCandidates = await Promise.all(
        knownSubtitleTracksFromPage(reported).map((candidate) =>
          resolveExtraSubtitle(
            candidate,
            frameProbe.sourceUrl,
            frameProbe.topicTitle,
            tabId,
          ),
        ),
      );

      const tracks = frameResolvedCandidates.filter(isPresent);

      if (tracks.length) {
        frameProbe.onSubtitles(tracks);
      }

      return;
    }

    const tab = await chrome.tabs.get(tabId).catch(() => null);

    const resolvedCandidates = await Promise.all(
      knownSubtitleTracksFromPage(reported).map((candidate) =>
        resolveExtraSubtitle(
          candidate,
          tab?.url || "",
          tab?.title || "",
          tabId,
        ),
      ),
    );

    const resolvedTracks = resolvedCandidates.filter(isPresent);

    if (!resolvedTracks.length) {
      return;
    }

    await mergeSubtitlesIntoTabState(tabId, tab?.url || "", resolvedTracks);
    await storeProbeSubtitles(tabId, resolvedTracks);
  }

  async function collectActiveTabSubtitles(
    tabId: number,
    pageUrl: string,
    tabTitle: string,
    existingSubtitles: readonly SubtitleTrack[],
  ): Promise<SubtitleTrack[]> {
    const response = externalRecord(
      await chrome.tabs
        .sendMessage(tabId, { type: "collect-page-subtitles" })
        .catch(() => null),
    );

    const existingUrls = new Set(existingSubtitles.map((track) => track.url));

    const candidates = knownSubtitleTracksFromPage(response?.tracks).filter(
      (candidate) => !existingUrls.has(candidate.url),
    );

    if (!candidates.length) {
      return [];
    }

    const resolvedCandidates = await Promise.all(
      candidates.map((candidate) =>
        resolveExtraSubtitle(candidate, pageUrl, tabTitle, tabId),
      ),
    );

    const resolved = resolvedCandidates.filter(isPresent);

    if (resolved.length) {
      await mergeSubtitlesIntoTabState(tabId, pageUrl, resolved);
    }

    return resolved;
  }

  return Object.freeze({
    mergeSubtitlesIntoTabState,
    recordSubtitle,
    recordPageSubtitles,
    collectActiveTabSubtitles,
  });
}
