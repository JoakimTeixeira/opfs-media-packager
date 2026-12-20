import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type { ExternalRecord } from "../lib/security/external-values.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  ProbedStream,
  SubtitleTrack,
  TabDetectionState,
  RuntimeMessageHandler,
} from "./types.ts";
import { clearDetectionState } from "./detection-clear-handler.ts";

interface DetectionMessageDependencies {
  readonly validTabId: (value: unknown) => value is number;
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
    outline: unknown,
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
    value: unknown,
  ) => TopicCompanionDocuments | undefined;
  readonly externalRecord: (value: unknown) => ExternalRecord | null;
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

type DetectionTitleDependencies = Pick<
  DetectionMessageDependencies,
  "isGenericStreamTitle" | "topicNumberPrefix"
>;

interface ResolveStreamTitleInput {
  readonly stream: ProbedStream;
  readonly streamCount: number;
  readonly authoritativeTitle: string;
  readonly outlinePrefix: string;
  readonly tabTitle: string;
}

interface UpgradeDetectedStreamsInput {
  readonly state: TabDetectionState;
  readonly stored: unknown;
  readonly tabId: number;
  readonly pageUrl: string;
  readonly pageHeading: string;
  readonly tabTitle: string;
}

function resolveStreamTitle(
  input: ResolveStreamTitleInput,
  dependencies: DetectionTitleDependencies,
): ProbedStream {
  const { stream, streamCount, authoritativeTitle, outlinePrefix, tabTitle } =
    input;

  const shouldReplaceTitle =
    Boolean(authoritativeTitle) &&
    (streamCount === 1 ||
      dependencies.isGenericStreamTitle(stream.title, tabTitle));

  const resolvedTitle = shouldReplaceTitle ? authoritativeTitle : stream.title;

  const prefixedTitle =
    outlinePrefix &&
    !dependencies.topicNumberPrefix(resolvedTitle) &&
    !dependencies.isGenericStreamTitle(resolvedTitle, tabTitle)
      ? `${outlinePrefix}${resolvedTitle}`
      : resolvedTitle;

  return prefixedTitle && prefixedTitle !== stream.title
    ? Object.freeze({ ...stream, title: prefixedTitle })
    : stream;
}

function upgradeDetectedStreams(
  input: UpgradeDetectedStreamsInput,
  dependencies: Pick<
    DetectionMessageDependencies,
    | "outlineKey"
    | "externalRecord"
    | "matchedOutlineTopic"
    | "topicNumberPrefix"
    | "isGenericStreamTitle"
  >,
): {
  readonly trackOutline: unknown;
  readonly authoritativeTitle: string;
  readonly streams: ProbedStream[];
} {
  const { state, stored, tabId, pageUrl, pageHeading, tabTitle } = input;

  const trackOutline =
    dependencies.externalRecord(stored)?.[dependencies.outlineKey(tabId)] ||
    null;

  const matchedTopic = dependencies.matchedOutlineTopic(
    trackOutline,
    pageUrl,
    pageHeading,
  );

  const outlineTitle =
    typeof matchedTopic?.fileTitle === "string" ? matchedTopic.fileTitle : "";

  const outlinePrefix = outlineTitle
    ? dependencies.topicNumberPrefix(outlineTitle)
    : "";

  const resolvedPageHeading =
    pageHeading && !dependencies.isGenericStreamTitle(pageHeading, tabTitle)
      ? pageHeading
      : "";

  const authoritativeTitle = outlineTitle || resolvedPageHeading;

  const streams = state.streams.map((stream) =>
    resolveStreamTitle(
      {
        stream,
        streamCount: state.streams.length,
        authoritativeTitle,
        outlinePrefix,
        tabTitle,
      },
      dependencies,
    ),
  );

  return { trackOutline, authoritativeTitle, streams };
}

function verifiedDocumentsForDetection(
  state: TabDetectionState,
  domDocumentsResponse: unknown,
  activePageTitle: string,
  dependencies: Pick<
    DetectionMessageDependencies,
    | "externalRecord"
    | "validatedDocumentsRecord"
    | "mergeTopicCompanionDocuments"
    | "isMismatchedTopicMarkdownTitle"
  >,
): TopicCompanionDocuments | undefined {
  const domDocuments = dependencies.validatedDocumentsRecord(
    dependencies.externalRecord(domDocumentsResponse)?.documents,
  );

  const mergedDocuments = dependencies.mergeTopicCompanionDocuments(
    state.documents,
    domDocuments,
  );

  if (
    mergedDocuments &&
    activePageTitle &&
    dependencies.isMismatchedTopicMarkdownTitle(
      activePageTitle,
      mergedDocuments,
    )
  ) {
    return undefined;
  }

  return mergedDocuments;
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

      void (async () => {
        try {
          const tab = await chrome.tabs.get(tabId);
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
            sendResponse(null);

            return;
          }

          const {
            trackOutline,
            authoritativeTitle,
            streams: upgradedStreams,
          } = upgradeDetectedStreams(
            {
              state,
              stored,
              tabId,
              pageUrl,
              pageHeading,
              tabTitle: tab.title || "",
            },
            {
              outlineKey,
              externalRecord,
              matchedOutlineTopic,
              topicNumberPrefix,
              isGenericStreamTitle,
            },
          );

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

          const activePageTitle =
            upgradedStreams[0]?.title || authoritativeTitle || pageHeading;

          const verifiedDocuments = verifiedDocumentsForDetection(
            state,
            domDocumentsResponse,
            activePageTitle,
            {
              externalRecord,
              validatedDocumentsRecord,
              mergeTopicCompanionDocuments,
              isMismatchedTopicMarkdownTitle,
            },
          );

          const currentTab = await chrome.tabs.get(tabId);

          if (currentTab.url !== tab.url) {
            sendResponse(null);

            return;
          }

          sendResponse({
            pageUrl,
            streams: upgradedStreams,
            subtitles: uniqueSubtitles([...state.subtitles, ...pageTracks]),
            ...(verifiedDocuments ? { documents: verifiedDocuments } : {}),
            ...(activePageTitle ? { pageTitle: activePageTitle } : {}),
            trackOutline,
          });
        } catch {
          sendResponse({ streams: [], subtitles: [], trackOutline: null });
        }
      })();

      return true;
    },
    "page-location"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      const safeUrl =
        typeof message.url === "string" ? safeMediaUrl(message.url) : null;

      const trustedMainFrame =
        sender.id === chrome.runtime.id && sender.frameId === 0;

      const hasMatchingOrigin = Boolean(
        safeUrl &&
        sender.url &&
        originOfUrl(safeUrl) === originOfUrl(sender.url),
      );

      if (
        tabId === undefined ||
        !trustedMainFrame ||
        !safeUrl ||
        !hasMatchingOrigin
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
    "clear-detections": (message, _sender, sendResponse) =>
      clearDetectionState(message, sendResponse, { validTabId, setState }),
  });
}
