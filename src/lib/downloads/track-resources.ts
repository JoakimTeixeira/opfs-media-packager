import type { TrackDownloadMode } from "./download-preferences.ts";
import { isExcalidrawSlidesUrl } from "../materials/topic-assets.ts";
import {
  buildTopicResourceOrdinals,
  formatDocumentResourceTitle,
  formatExtraNoteResourceTitle,
  formatExtraVideoResourceTitle,
  type TopicResourceOrdinals,
} from "./track-resource-naming.ts";

export type TrackResourceKind =
  | "video"
  | "subtitle"
  | "markdown"
  | "pdf"
  | "image"
  | "document"
  | "diagram"
  | "slides";

export type TrackResourceStatus =
  "pending" | "downloading" | "completed" | "skipped" | "reused" | "failed";

interface TrackNamedAsset {
  readonly title?: string;
  readonly filename?: string;
  readonly url?: string;
  readonly sourceUrl?: string;
}

interface TrackSubtitleInput {
  readonly url?: string;
  readonly language?: string;
}

interface TrackTopicResourceInput {
  readonly title?: string;
  readonly primaryVideoTitle?: string;
  readonly url?: string;
  readonly qualityOptions?: readonly { readonly url?: string }[];
  readonly subtitles?: readonly TrackSubtitleInput[];
  readonly extraVideos?: readonly {
    readonly url?: string;
    readonly title?: string;
    readonly sourceUrl?: string;
    readonly subtitles?: readonly TrackSubtitleInput[];
  }[];
  readonly documents?: {
    readonly markdown?: string;
    readonly extraNotes?: readonly (TrackNamedAsset & {
      readonly markdown?: string;
    })[];
    readonly pdfs?: readonly TrackNamedAsset[];
    readonly images?: readonly TrackNamedAsset[];
    readonly files?: readonly TrackNamedAsset[];
    readonly diagrams?: readonly TrackNamedAsset[];
    readonly slides?: readonly TrackNamedAsset[];
  };
}

export interface TrackResourceProgress {
  readonly id: string;
  readonly topicOrder: number;
  readonly topicTitle: string;
  readonly kind: TrackResourceKind;
  readonly ordinal: number;
  readonly title: string;
  readonly status: TrackResourceStatus;
  readonly percentage: number;
  readonly detail?: string;
}

interface TrackResourcePlanOptions {
  readonly mode: TrackDownloadMode;
  readonly includeSubtitles: boolean;
}

interface TrackVideoResourceInput {
  readonly title?: string;
  readonly url?: string;
  readonly qualityOptions?: readonly { readonly url?: string }[] | null;
  readonly subtitles?: readonly {
    readonly url?: string;
    readonly language?: string;
  }[];
}

function addResource(
  resources: TrackResourceProgress[],
  topicOrder: number,
  topicTitle: string,
  kind: TrackResourceKind,
  ordinal: number,
  title: string,
): void {
  resources.push({
    id: `topic-${topicOrder}-${kind}-${ordinal}`,
    topicOrder,
    topicTitle,
    kind,
    ordinal,
    title,
    status: "pending",
    percentage: 0,
  });
}

interface TopicVideoResourcesInput {
  readonly resources: TrackResourceProgress[];
  readonly topic: TrackTopicResourceInput;
  readonly topicOrder: number;
  readonly topicTitle: string;
  readonly includeSubtitles: boolean;
  readonly ordinals: TopicResourceOrdinals;
}

function addTopicVideos({
  resources,
  topic,
  topicOrder,
  topicTitle,
  includeSubtitles,
  ordinals,
}: TopicVideoResourcesInput): void {
  const topicVideoResources: TrackVideoResourceInput[] = [
    {
      title: topic.primaryVideoTitle || topicTitle,
      url: topic.url,
      qualityOptions: topic.qualityOptions,
      subtitles: topic.subtitles,
    },
    ...(topic.extraVideos || []).map((videoResource, extraIndex) => ({
      title: formatExtraVideoResourceTitle(
        topicTitle,
        ordinals.videos[extraIndex] ?? extraIndex + 1,
        videoResource.title || "",
      ),
      url: videoResource.url,
      qualityOptions: null,
      subtitles: videoResource.subtitles,
    })),
  ].filter(
    (videoResource) =>
      videoResource.url || videoResource.qualityOptions?.length,
  );

  for (const [ordinal, videoResource] of topicVideoResources.entries()) {
    addResource(
      resources,
      topicOrder,
      topicTitle,
      "video",
      ordinal,
      videoResource.title || `${topicTitle} video ${ordinal + 1}`,
    );

    const subtitle = videoResource.subtitles?.find((track) => track.url);

    if (includeSubtitles && subtitle?.url) {
      addResource(
        resources,
        topicOrder,
        topicTitle,
        "subtitle",
        ordinal,
        `${videoResource.title || topicTitle} · ${subtitle.language || "Subtitle"}`,
      );
    }
  }
}

interface NamedTopicResourcesInput {
  readonly resources: TrackResourceProgress[];
  readonly topicOrder: number;
  readonly topicTitle: string;
  readonly kind: TrackResourceKind;
  readonly entries: readonly (TrackNamedAsset & {
    readonly markdown?: string;
  })[];
  readonly fallbackLabel: string;
  readonly defaultExtension?:
    string | ((entry: { readonly url?: string }) => string | undefined);
  readonly ordinals: TopicResourceOrdinals;
  readonly ordinalOffset?: number;
}

function addNamedResources({
  resources,
  topicOrder,
  topicTitle,
  kind,
  entries,
  fallbackLabel,
  defaultExtension,
  ordinals,
  ordinalOffset = 0,
}: NamedTopicResourcesInput): void {
  for (const [index, entry] of entries.entries()) {
    if (kind === "markdown" && !entry.markdown?.trim()) {
      continue;
    }

    const ordinal = index + ordinalOffset;
    const fallbackStem = `${fallbackLabel} ${index + 1}`;

    const resolvedDefaultExtension =
      typeof defaultExtension === "function"
        ? defaultExtension(entry)
        : defaultExtension;

    const displayTitle =
      kind === "markdown"
        ? formatExtraNoteResourceTitle(
            topicTitle,
            ordinals.notes[index] ?? index + 1,
            entry.title || "",
          )
        : formatDocumentResourceTitle({
            topicTitle,
            rawName: entry.title || entry.filename || "",
            fallbackStem,
            defaultExtension: resolvedDefaultExtension,
            sourceUrl: entry.sourceUrl,
            ordinalBySource: ordinals.bySource,
          });

    addResource(resources, topicOrder, topicTitle, kind, ordinal, displayTitle);
  }
}

function slidesDefaultExtension(entry: { readonly url?: string }): string {
  return entry.url && isExcalidrawSlidesUrl(entry.url) ? "pptx" : "pdf";
}

function addTopicDocuments(
  resources: TrackResourceProgress[],
  topic: TrackTopicResourceInput,
  topicOrder: number,
  topicTitle: string,
  ordinals: TopicResourceOrdinals,
): void {
  const documents = topic.documents;

  if (!documents) {
    return;
  }

  const base = { resources, topicOrder, topicTitle, ordinals };

  const groups: readonly Omit<NamedTopicResourcesInput, keyof typeof base>[] = [
    {
      kind: "pdf",
      entries: documents.pdfs || [],
      fallbackLabel: "PDF",
      defaultExtension: "pdf",
    },
    {
      kind: "document",
      entries: documents.files || [],
      fallbackLabel: "Document",
    },
    { kind: "image", entries: documents.images || [], fallbackLabel: "Image" },
    {
      kind: "diagram",
      entries: documents.diagrams || [],
      fallbackLabel: "Diagram",
      defaultExtension: "svg",
    },
    {
      kind: "slides",
      entries: documents.slides || [],
      fallbackLabel: "Slides",
      defaultExtension: slidesDefaultExtension,
    },
    {
      kind: "markdown",
      entries: documents.extraNotes || [],
      fallbackLabel: "Note",
      ordinalOffset: 1,
    },
  ];

  for (const group of groups) {
    addNamedResources({ ...base, ...group });
  }

  if (documents.markdown?.trim()) {
    addResource(resources, topicOrder, topicTitle, "markdown", 0, topicTitle);
  }
}

function addResourcesForTopic(
  resources: TrackResourceProgress[],
  topic: TrackTopicResourceInput,
  topicOrder: number,
  options: TrackResourcePlanOptions,
): void {
  const topicTitle = topic.title || `Topic ${topicOrder + 1}`;
  const ordinals = buildTopicResourceOrdinals(topic);

  if (options.mode !== "documents") {
    addTopicVideos({
      resources,
      topic,
      topicOrder,
      topicTitle,
      includeSubtitles: options.includeSubtitles,
      ordinals,
    });

    if (!topic.url && !topic.qualityOptions?.length) {
      const subtitle = topic.subtitles?.find((track) => track.url);

      if (options.includeSubtitles && subtitle?.url) {
        addResource(
          resources,
          topicOrder,
          topicTitle,
          "subtitle",
          0,
          `${topicTitle} · ${subtitle.language || "Subtitle"}`,
        );
      }
    }
  }

  if (options.mode !== "videos") {
    addTopicDocuments(resources, topic, topicOrder, topicTitle, ordinals);
  }
}

export function createTrackResourcePlan(
  topics: readonly TrackTopicResourceInput[],
  options: TrackResourcePlanOptions,
): readonly TrackResourceProgress[] {
  const resources: TrackResourceProgress[] = [];

  for (const [topicOrder, topic] of topics.entries()) {
    addResourcesForTopic(resources, topic, topicOrder, options);
  }

  return resources;
}

export function updateTrackResourceProgress(
  resource: TrackResourceProgress,
  status: TrackResourceStatus,
  percentage: number,
  detail?: string,
): TrackResourceProgress {
  const boundedPercentage = Math.min(100, Math.max(0, Math.round(percentage)));
  const trimmedDetail = detail?.trim();

  return Object.freeze({
    id: resource.id,
    topicOrder: resource.topicOrder,
    topicTitle: resource.topicTitle,
    kind: resource.kind,
    ordinal: resource.ordinal,
    title: resource.title,
    status,
    percentage: resourcePercentageForState(status, boundedPercentage),
    ...(trimmedDetail ? { detail: trimmedDetail } : {}),
  });
}

function resourcePercentageForState(
  status: TrackResourceStatus,
  boundedPercentage: number,
): number {
  if (status === "completed" || status === "skipped" || status === "reused") {
    return 100;
  }

  if (status === "pending" || status === "failed") {
    return 0;
  }

  return boundedPercentage;
}

export function overallTrackProgress(
  resources: readonly TrackResourceProgress[],
): number {
  if (!resources.length) {
    return 0;
  }

  return Math.round(
    resources.reduce((total, resource) => total + resource.percentage, 0) /
      resources.length,
  );
}
