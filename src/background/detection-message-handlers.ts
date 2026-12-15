import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type {
  ExternalRecord,
  ExternalValue,
} from "../lib/security/external-values.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  ProbedStream,
  SubtitleTrack,
  TabDetectionState,
  RuntimeMessageHandler,
} from "./types.ts";

interface DetectionMessageDependencies {
  readonly validTabId: (value: ExternalValue) => value is number;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly refreshStoredQualityOptions: (
    tabId: number,
  ) => Promise<TabDetectionState>;
  readonly outlineKey: (tabId: number) => string;
  readonly fetchActiveTabHeading: (tabId: number) => Promise<string>;
  readonly matchedOutlineTopic: (
    outline: ExternalValue,
    pageUrl: string,
    heading: string,
  ) => ExternalRecord | null;
  readonly topicNumberPrefix: (title: string) => string;
  readonly isGenericStreamTitle: (title: string, tabTitle: string) => boolean;
  readonly persistRefreshedStreams: (
    tabId: number,
    snapshot: TabDetectionState,
    streams: readonly ProbedStream[],
  ) => Promise<TabDetectionState>;
  readonly collectActiveTabSubtitles: (
    tabId: number,
    pageUrl: string,
    tabTitle: string,
    existing: readonly SubtitleTrack[],
  ) => Promise<readonly SubtitleTrack[]>;
  readonly validatedDocumentsRecord: (
    value: ExternalValue,
  ) => TopicCompanionDocuments | undefined;
  readonly externalRecord: (value: ExternalValue) => ExternalRecord | null;
  readonly mergeTopicCompanionDocuments: (
    left: TopicCompanionDocuments | undefined,
    right: TopicCompanionDocuments | undefined,
  ) => TopicCompanionDocuments | undefined;
  readonly isMismatchedTopicMarkdownTitle: (
    title: string,
    documents: TopicCompanionDocuments,
  ) => boolean;
  readonly uniqueSubtitles: (
    tracks: readonly SubtitleTrack[],
  ) => readonly SubtitleTrack[];
  readonly originOfUrl: (url: string) => string;
  readonly ensureMainWorldProbeInjected: (tabId: number) => Promise<boolean>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
}

export function createDetectionMessageHandlers({
  validTabId,
  enqueueDetection,
  synchronizePageState,
  refreshStoredQualityOptions,
  outlineKey,
  fetchActiveTabHeading,
  matchedOutlineTopic,
  topicNumberPrefix,
  isGenericStreamTitle,
  persistRefreshedStreams,
  collectActiveTabSubtitles,
  validatedDocumentsRecord,
  externalRecord,
  mergeTopicCompanionDocuments,
  isMismatchedTopicMarkdownTitle,
  uniqueSubtitles,
  originOfUrl,
  ensureMainWorldProbeInjected,
  setState,
}: DetectionMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  return Object.freeze({
    "list-detections"(message, _sender, sendResponse) {
      const tabId = message.tabId;

      if (!validTabId(tabId)) {
        sendResponse({ error: "Invalid tab." });

        return false;
      }

      chrome.tabs
        .get(tabId)
        .then(async (tab) => {
          const pageUrl = tab.url || "";

          await enqueueDetection(() => synchronizePageState(tabId, pageUrl));

          const [state, stored, domDocumentsResponse, pageHeading] =
            await Promise.all([
              refreshStoredQualityOptions(tabId),
              chrome.storage.session.get(outlineKey(tabId)),
              chrome.tabs
                .sendMessage(
                  tabId,
                  { type: "extract-topic-documents" },
                  { frameId: 0 },
                )
                .catch(() => null),
              fetchActiveTabHeading(tabId),
            ]);

          if (state.pageUrl !== pageUrl) {
            return null;
          }

          const trackOutline = stored[outlineKey(tabId)] || null;

          const matchedTopic = matchedOutlineTopic(
            trackOutline,
            pageUrl,
            pageHeading,
          );

          const outlineTitle =
            typeof matchedTopic?.fileTitle === "string"
              ? matchedTopic.fileTitle
              : "";

          const outlinePrefix = outlineTitle
            ? topicNumberPrefix(outlineTitle)
            : "";

          const resolvedPageHeading =
            pageHeading && !isGenericStreamTitle(pageHeading, tab.title || "")
              ? pageHeading
              : "";

          const authoritativeTitle = outlineTitle || resolvedPageHeading;

          const upgradedStreams = state.streams.map((stream) => {
            const shouldReplaceTitle =
              Boolean(authoritativeTitle) &&
              (state.streams.length === 1 ||
                isGenericStreamTitle(stream.title, tab.title || ""));

            const resolvedTitle = shouldReplaceTitle
              ? authoritativeTitle
              : stream.title;

            const prefixedTitle =
              outlinePrefix &&
              !topicNumberPrefix(resolvedTitle) &&
              !isGenericStreamTitle(resolvedTitle, tab.title || "")
                ? `${outlinePrefix}${resolvedTitle}`
                : resolvedTitle;

            return prefixedTitle && prefixedTitle !== stream.title
              ? Object.freeze({ ...stream, title: prefixedTitle })
              : stream;
          });

          const streamsChanged = upgradedStreams.some(
            (stream, index) => stream !== state.streams[index],
          );

          if (streamsChanged) {
            await persistRefreshedStreams(tabId, state, upgradedStreams);
          }

          const pageTracks = await collectActiveTabSubtitles(
            tabId,
            pageUrl,
            tab.title || "",
            state.subtitles,
          );

          const domDocuments = validatedDocumentsRecord(
            externalRecord(domDocumentsResponse)?.documents,
          );

          const mergedDocuments = mergeTopicCompanionDocuments(
            state.documents,
            domDocuments,
          );

          const activePageTitle =
            upgradedStreams[0]?.title || authoritativeTitle || pageHeading;

          const verifiedDocuments =
            mergedDocuments &&
            activePageTitle &&
            isMismatchedTopicMarkdownTitle(activePageTitle, mergedDocuments)
              ? undefined
              : mergedDocuments;

          const currentTab = await chrome.tabs.get(tabId);

          if (currentTab.url !== tab.url) {
            return null;
          }

          return {
            pageUrl,
            streams: upgradedStreams,
            subtitles: uniqueSubtitles([...state.subtitles, ...pageTracks]),
            ...(verifiedDocuments ? { documents: verifiedDocuments } : {}),
            ...(activePageTitle ? { pageTitle: activePageTitle } : {}),
            trackOutline,
          };
        })
        .then((payload) => sendResponse(payload))
        .catch(() =>
          sendResponse({ streams: [], subtitles: [], trackOutline: null }),
        );

      return true;
    },
    "page-location"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      const safeUrl =
        typeof message.url === "string" ? safeMediaUrl(message.url) : null;

      if (
        tabId === undefined ||
        sender.id !== chrome.runtime.id ||
        sender.frameId !== 0 ||
        !safeUrl ||
        !sender.url ||
        originOfUrl(safeUrl) !== originOfUrl(sender.url)
      ) {
        return false;
      }

      enqueueDetection(async () => {
        const currentTab = await chrome.tabs.get(tabId);

        if (currentTab.url !== safeUrl) {
          return false;
        }

        await synchronizePageState(tabId, safeUrl);

        return true;
      })
        .then(async (isCurrentPage) => {
          if (isCurrentPage && isTrackPage(safeUrl)) {
            await ensureMainWorldProbeInjected(tabId);
          }

          sendResponse({ ok: true });
        })
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "clear-detections"(message, _sender, sendResponse) {
      const tabId = message.tabId;

      if (!validTabId(tabId)) {
        sendResponse({ error: "Invalid tab." });

        return false;
      }

      chrome.tabs
        .get(tabId)
        .catch(() => null)
        .then((tab) =>
          setState(tabId, {
            pageUrl: tab?.url || "",
            streams: [],
            subtitles: [],
          }),
        )
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
  });
}
