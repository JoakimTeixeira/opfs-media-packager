import { uniqueSubtitles } from "./subtitle-resolver.ts";
import { boundedText } from "../lib/security/security.ts";
import { stripTrailingSiteSuffixes } from "../lib/track/track-plan.ts";
import {
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import {
  qualityOptionKey,
  type VideoQualityOption,
} from "../lib/media/hls-master.ts";
import { streamIdentity } from "../lib/media/stream-identity.ts";
import type { ProbedStream, TopicExtraVideo } from "./types.ts";

const MAX_LINKED_TITLE_LENGTH = 240;

export function uniqueQualityOptions(
  qualityOptions: readonly VideoQualityOption[],
): VideoQualityOption[] {
  return qualityOptions
    .filter(
      (qualityOption, index, all) =>
        all.findIndex(
          (item) => qualityOptionKey(item) === qualityOptionKey(qualityOption),
        ) === index,
    )
    .sort(
      (left, right) =>
        Number.parseInt(right.label, 10) - Number.parseInt(left.label, 10),
    );
}

export function cleanLinkedTitle(rawTitle: string): string {
  const cleanedTitle = boundedText(rawTitle, MAX_LINKED_TITLE_LENGTH)
    .replace(/\s+/g, " ")
    .trim();

  if (!cleanedTitle) {
    return "";
  }

  return stripTrailingSiteSuffixes(cleanedTitle) || cleanedTitle;
}

/**
 * Combines an item's numeric order prefix (e.g. "3.8 ") with a linked video's
 * own title when the item points to an external/linked video post.
 */
export function resolvedTopicTitle(
  topicFileTitle: string,
  linkedTitle?: string,
): string {
  const cleanedLinkedTitle = cleanLinkedTitle(linkedTitle || "");

  if (!cleanedLinkedTitle) {
    return topicFileTitle;
  }

  const topicOrderPrefix = /^(\d+\.\d+\s+)/.exec(topicFileTitle)?.[1] || "";

  return `${topicOrderPrefix}${cleanedLinkedTitle}`;
}

function toExtraVideoEntry(
  stream: ProbedStream,
  title: string,
): TopicExtraVideo {
  return Object.freeze({
    key: stream.key,
    url: stream.url,
    host: stream.host,
    title,
    sourceUrl: stream.sourceUrl,
    ...(stream.embedUrl ? { embedUrl: stream.embedUrl } : {}),
    kind: stream.kind,
    qualityOptions: stream.qualityOptions,
    subtitles: stream.subtitles,
  });
}

function appendUniqueExtraVideo(
  existing: readonly TopicExtraVideo[],
  incoming: ProbedStream,
  incomingTitle: string,
  primaryIdentity: string,
): readonly TopicExtraVideo[] {
  const incomingIdentity = streamIdentity(incoming.url) || incoming.key;

  if (!incoming.url || incomingIdentity === primaryIdentity) {
    return existing;
  }

  if (
    existing.some(
      (video) => (streamIdentity(video.url) || video.key) === incomingIdentity,
    )
  ) {
    return existing;
  }

  return Object.freeze([
    ...existing,
    toExtraVideoEntry(incoming, incomingTitle),
  ]);
}

function mergeDistinctExtraVideoStream(
  current: ProbedStream,
  incoming: ProbedStream,
  documents: TopicCompanionDocuments | undefined,
  primaryIdentity: string,
  options: {
    readonly primaryTitleForSplit?: string;
    readonly incomingVideoTitle?: string;
  },
): ProbedStream {
  const nextExtraVideos = appendUniqueExtraVideo(
    current.extraVideos || [],
    incoming,
    options.incomingVideoTitle || incoming.title,
    primaryIdentity,
  );

  const primaryVideoTitle =
    current.primaryVideoTitle || options.primaryTitleForSplit;

  return Object.freeze({
    ...current,
    ...(primaryVideoTitle ? { primaryVideoTitle } : {}),
    extraVideos: nextExtraVideos,
    ...(documents ? { documents } : {}),
  });
}

function hasDistinctStreamIdentity(
  primaryIdentity: string,
  incomingIdentity: string,
): boolean {
  return Boolean(
    primaryIdentity && incomingIdentity && incomingIdentity !== primaryIdentity,
  );
}

function shouldPreferIncomingStream(
  current: ProbedStream,
  incoming: ProbedStream,
): boolean {
  const currentHasNoUrl = !current.url;

  const incomingIsBetterManifest =
    incoming.kind === "master" && current.kind !== "master";

  const incomingHasMoreQualityOptions =
    incoming.qualityOptions.length > current.qualityOptions.length;

  return (
    Boolean(incoming.url) &&
    (currentHasNoUrl ||
      incomingIsBetterManifest ||
      incomingHasMoreQualityOptions)
  );
}

function mergeSameTopicStream(
  current: ProbedStream,
  incoming: ProbedStream,
  documents: TopicCompanionDocuments | undefined,
  preferIncoming: boolean,
): ProbedStream {
  const base = preferIncoming ? incoming : current;
  const isMaster = current.kind === "master" || incoming.kind === "master";
  const embedUrl = incoming.embedUrl || current.embedUrl;

  return Object.freeze({
    ...base,
    ...(embedUrl ? { embedUrl } : {}),
    kind: isMaster ? ("master" as const) : base.kind,
    qualityOptions: uniqueQualityOptions([
      ...current.qualityOptions,
      ...incoming.qualityOptions,
    ]),
    subtitles: uniqueSubtitles([...current.subtitles, ...incoming.subtitles]),
    ...(current.primaryVideoTitle
      ? { primaryVideoTitle: current.primaryVideoTitle }
      : {}),
    ...(current.extraVideos?.length
      ? { extraVideos: current.extraVideos }
      : {}),
    ...(documents ? { documents } : {}),
  });
}

function buildDocumentMergeOptions(options?: {
  readonly preferSecondaryMarkdown?: boolean;
  readonly secondaryAsExtraNote?: {
    readonly title: string;
    readonly sourceUrl?: string;
  };
}): Parameters<typeof mergeTopicCompanionDocuments>[2] {
  if (options?.preferSecondaryMarkdown) {
    return { preferSecondaryMarkdown: true };
  }

  return options?.secondaryAsExtraNote
    ? { secondaryAsExtraNote: options.secondaryAsExtraNote }
    : undefined;
}

export function mergeCapturedStream(
  current: ProbedStream | null,
  incoming: ProbedStream,
  options?: {
    readonly appendDistinctVideo?: boolean;
    readonly preferSecondaryMarkdown?: boolean;
    readonly secondaryAsExtraNote?: {
      readonly title: string;
      readonly sourceUrl?: string;
    };
    readonly primaryTitleForSplit?: string;
    readonly incomingVideoTitle?: string;
  },
): ProbedStream {
  if (!current) {
    return incoming;
  }

  const documents = mergeTopicCompanionDocuments(
    current.documents,
    incoming.documents,
    buildDocumentMergeOptions(options),
  );

  const primaryIdentity = current.url
    ? streamIdentity(current.url) || current.key
    : "";

  const incomingIdentity = incoming.url
    ? streamIdentity(incoming.url) || incoming.key
    : "";

  if (
    options?.appendDistinctVideo &&
    hasDistinctStreamIdentity(primaryIdentity, incomingIdentity)
  ) {
    return mergeDistinctExtraVideoStream(
      current,
      incoming,
      documents,
      primaryIdentity,
      options,
    );
  }

  return mergeSameTopicStream(
    current,
    incoming,
    documents,
    shouldPreferIncomingStream(current, incoming),
  );
}

export function resolvedEntryTitle(
  topicFileTitle: string,
  previousTitle: string | undefined,
  streamLinkedTitle: string | undefined,
  hasExtraVideos: boolean,
): string {
  if (hasExtraVideos) {
    return topicFileTitle;
  }

  if (streamLinkedTitle) {
    return resolvedTopicTitle(topicFileTitle, streamLinkedTitle);
  }

  return previousTitle || topicFileTitle;
}
