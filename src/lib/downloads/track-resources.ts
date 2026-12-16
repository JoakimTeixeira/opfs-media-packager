import type { TrackDownloadMode } from "./download-preferences.ts";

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
  "pending" | "downloading" | "completed" | "skipped" | "failed";

interface TrackTopicResourceInput {
  readonly title?: string;
  readonly primaryVideoTitle?: string;
  readonly url?: string;
  readonly qualityOptions?: readonly { readonly url?: string }[];
  readonly subtitles?: readonly {
    readonly url?: string;
    readonly language?: string;
  }[];
  readonly extraVideos?: readonly {
    readonly url?: string;
    readonly title?: string;
    readonly subtitles?: readonly {
      readonly url?: string;
      readonly language?: string;
    }[];
  }[];
  readonly documents?: {
    readonly markdown?: string;
    readonly extraNotes?: readonly {
      readonly title?: string;
      readonly markdown?: string;
    }[];
    readonly pdfs?: readonly { readonly filename?: string }[];
    readonly images?: readonly { readonly filename?: string }[];
    readonly files?: readonly { readonly filename?: string }[];
    readonly diagrams?: readonly { readonly title?: string }[];
    readonly slides?: readonly { readonly title?: string }[];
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

function addTopicVideos(
  resources: TrackResourceProgress[],
  topic: TrackTopicResourceInput,
  topicOrder: number,
  topicTitle: string,
  includeSubtitles: boolean,
): void {
  const topicVideoResources: TrackVideoResourceInput[] = [
    {
      title: topic.primaryVideoTitle || topicTitle,
      url: topic.url,
      qualityOptions: topic.qualityOptions,
      subtitles: topic.subtitles,
    },
    ...(topic.extraVideos || []).map((videoResource) => ({
      title: videoResource.title,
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

function addNamedResources(
  resources: TrackResourceProgress[],
  topicOrder: number,
  topicTitle: string,
  kind: TrackResourceKind,
  entries: readonly {
    readonly title?: string;
    readonly filename?: string;
    readonly markdown?: string;
  }[],
  fallbackLabel: string,
  ordinalOffset = 0,
): void {
  for (const [index, entry] of entries.entries()) {
    if (kind === "markdown" && !entry.markdown?.trim()) {
      continue;
    }

    const ordinal = index + ordinalOffset;

    addResource(
      resources,
      topicOrder,
      topicTitle,
      kind,
      ordinal,
      entry.title ||
        entry.filename ||
        `${topicTitle} ${fallbackLabel} ${index + 1}`,
    );
  }
}

function addTopicDocuments(
  resources: TrackResourceProgress[],
  topic: TrackTopicResourceInput,
  topicOrder: number,
  topicTitle: string,
): void {
  const documents = topic.documents;

  if (!documents) {
    return;
  }

  if (documents.markdown?.trim()) {
    addResource(resources, topicOrder, topicTitle, "markdown", 0, topicTitle);
  }

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "markdown",
    documents.extraNotes || [],
    "note",
    1,
  );

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "pdf",
    documents.pdfs || [],
    "PDF",
  );

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "image",
    documents.images || [],
    "image",
  );

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "document",
    documents.files || [],
    "document",
  );

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "diagram",
    documents.diagrams || [],
    "diagram",
  );

  addNamedResources(
    resources,
    topicOrder,
    topicTitle,
    "slides",
    documents.slides || [],
    "slides",
  );
}

function addResourcesForTopic(
  resources: TrackResourceProgress[],
  topic: TrackTopicResourceInput,
  topicOrder: number,
  options: TrackResourcePlanOptions,
): void {
  const topicTitle = topic.title || `Topic ${topicOrder + 1}`;

  if (options.mode !== "documents") {
    addTopicVideos(
      resources,
      topic,
      topicOrder,
      topicTitle,
      options.includeSubtitles,
    );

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
    addTopicDocuments(resources, topic, topicOrder, topicTitle);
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
): TrackResourceProgress {
  const boundedPercentage = Math.min(100, Math.max(0, Math.round(percentage)));

  return Object.freeze({
    ...resource,
    status,
    percentage: resourcePercentageForState(status, boundedPercentage),
  });
}

function resourcePercentageForState(
  status: TrackResourceStatus,
  boundedPercentage: number,
): number {
  if (status === "completed" || status === "skipped") {
    return 100;
  }

  if (status === "pending") {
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
