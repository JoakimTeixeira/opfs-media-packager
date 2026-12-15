import { uniqueSubtitles } from "./subtitle-resolver.ts";
import {
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { streamIdentity } from "../lib/media/stream-identity.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { validatedDocumentsRecord } from "./document-validation.ts";
import {
  cleanLinkedTitle,
  uniqueQualityOptions,
} from "./track-topic-stream-merge.ts";
import type {
  HiddenFrameProbe,
  ProbedStream,
  SubtitleCandidate,
  TrackStreamSignal,
  TabDetectionState,
  WorkerTabProbe,
} from "./types.ts";

interface TrackStreamRecorderDependencies {
  readonly mediaAuthorizationRuleId: number;
  readonly hiddenFrameProbes: Map<string, HiddenFrameProbe>;
  readonly hiddenFrameKey: (tabId: number, frameId: number) => string;
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
  readonly enqueueDetection: <T>(task: () => Promise<T>) => Promise<T>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
  readonly storeProbedStream: (
    tabId: number,
    stream: ProbedStream,
  ) => Promise<void>;
  readonly buildProbedStream: (
    rawUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly resolveEmbedPlayerStream: (
    rawEmbedUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly fetchActiveTabHeading: (tabId: number) => Promise<string>;
}

export function createTrackStreamRecorder({
  mediaAuthorizationRuleId,
  hiddenFrameProbes,
  hiddenFrameKey,
  getTabProbe,
  enqueueDetection,
  synchronizePageState,
  setState,
  storeProbedStream,
  buildProbedStream,
  resolveEmbedPlayerStream,
  fetchActiveTabHeading,
}: TrackStreamRecorderDependencies) {
  async function storeActiveTabProbedStream(
    tabId: number,
    pageUrl: string,
    built: ProbedStream,
    documents?: TopicCompanionDocuments,
  ): Promise<void> {
    await enqueueDetection(async () => {
      const state = await synchronizePageState(tabId, pageUrl);
      const key = streamIdentity(built.url) || built.key || built.url;

      const existing = state.streams.find(
        (item) => (streamIdentity(item.url) || item.key || item.url) === key,
      );

      const merged: ProbedStream = Object.freeze({
        ...built,
        title:
          existing?.title && existing.title !== "Track stream"
            ? existing.title
            : built.title,
        qualityOptions: uniqueQualityOptions([
          ...built.qualityOptions,
          ...(existing?.qualityOptions || []),
        ]),
        subtitles: uniqueSubtitles([
          ...built.subtitles,
          ...(existing?.subtitles || []),
        ]),
      });

      const streams = [
        merged,
        ...state.streams.filter(
          (item) => (streamIdentity(item.url) || item.key || item.url) !== key,
        ),
      ];

      const subtitles = uniqueSubtitles([
        ...state.subtitles,
        ...merged.subtitles,
      ]);

      const mergedDocuments = mergeTopicCompanionDocuments(
        state.documents,
        documents,
      );

      await setState(tabId, {
        pageUrl: state.pageUrl || pageUrl,
        streams,
        subtitles,
        ...(mergedDocuments ? { documents: mergedDocuments } : {}),
      });
    });
  }

  async function resolveFrameProbeStream(
    frameProbe: HiddenFrameProbe,
    baseUrl: string | null,
    embedUrl: string | null,
    extraSubtitles: readonly SubtitleCandidate[],
    tabId: number,
  ): Promise<ProbedStream | null> {
    if (baseUrl) {
      return buildProbedStream(
        baseUrl,
        frameProbe.sourceUrl,
        extraSubtitles,
        frameProbe.ruleId,
        frameProbe.topicTitle,
        tabId,
      );
    }

    return embedUrl
      ? resolveEmbedPlayerStream(
          embedUrl,
          frameProbe.sourceUrl,
          extraSubtitles,
          frameProbe.ruleId,
          frameProbe.topicTitle,
          tabId,
        )
      : null;
  }

  async function recordTabTrackStream(
    tabId: number,
    stream: TrackStreamSignal,
    baseUrl: string | null,
    embedUrl: string | null,
    extraSubtitles: readonly SubtitleCandidate[],
    documents: TopicCompanionDocuments | undefined,
  ): Promise<void> {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const pageUrl = safeMediaUrl(stream?.sourceUrl) || tab?.url || "";

    if (!pageUrl || tab?.url !== pageUrl) {
      return;
    }

    if (embedUrl && !baseUrl) {
      const pageHeading = await fetchActiveTabHeading(tabId);

      const embedStream = await resolveEmbedPlayerStream(
        embedUrl,
        pageUrl,
        extraSubtitles,
        mediaAuthorizationRuleId,
        pageHeading || cleanLinkedTitle(tab?.title || ""),
        tabId,
      );

      const currentEmbedTab = await chrome.tabs.get(tabId).catch(() => null);

      if (embedStream && currentEmbedTab?.url === pageUrl) {
        const preferredTitle = pageHeading || embedStream.title;

        await storeActiveTabProbedStream(
          tabId,
          pageUrl,
          preferredTitle !== embedStream.title
            ? Object.freeze({ ...embedStream, title: preferredTitle })
            : embedStream,
          documents,
        );
      }

      return;
    }

    const probe = await getTabProbe(tabId);

    if (!probe || !baseUrl) {
      return;
    }

    const built = await buildProbedStream(
      baseUrl,
      pageUrl,
      extraSubtitles,
      mediaAuthorizationRuleId,
      "",
      tabId,
    );

    const currentTab = await chrome.tabs.get(tabId).catch(() => null);

    if (built && currentTab?.url === pageUrl) {
      await storeProbedStream(
        tabId,
        documents ? { ...built, documents } : built,
      );
    }
  }

  async function recordTrackStream(
    tabId: number,
    stream: TrackStreamSignal,
    frameId = 0,
  ): Promise<void> {
    const frameProbe = hiddenFrameProbes.get(hiddenFrameKey(tabId, frameId));
    const baseUrl = safeMediaUrl(stream?.mediaUrl) || safeMediaUrl(stream?.url);
    const embedUrl = normalizeEmbedPlayerUrl(stream?.embedUrl);

    if (!baseUrl && !embedUrl) {
      return;
    }

    const documents = validatedDocumentsRecord(stream?.documents);

    const extraSubtitles = Array.isArray(stream?.subtitles)
      ? stream.subtitles
      : [];

    if (frameProbe) {
      const built = await resolveFrameProbeStream(
        frameProbe,
        baseUrl,
        embedUrl,
        extraSubtitles,
        tabId,
      );

      if (built) {
        frameProbe.onStream(documents ? { ...built, documents } : built);
      }

      return;
    }

    await recordTabTrackStream(
      tabId,
      stream,
      baseUrl,
      embedUrl,
      extraSubtitles,
      documents,
    );
  }

  return Object.freeze({ recordTrackStream });
}
