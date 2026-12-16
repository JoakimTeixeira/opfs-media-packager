import {
  countTopicCompanionDocuments,
  extractTopicFileAttachments,
  extractRichTextLinkedPostUrls,
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { extractRichTextField, nestedTopicField } from "./topic-payload.ts";
import {
  extractLinkedUrlsFromJson,
  isObjectRecord,
  tryParseJson,
} from "./link-extraction.ts";
import type {
  GenericTopicTemplate,
  OriginFetchOutcome,
  ProbedStream,
} from "./types.ts";

const MAX_PAYLOAD_LINKED_URLS = 5;
const MAX_TOPIC_FILE_PAGES = 5;

interface TopicFileProbeDependencies {
  readonly spaceId: () => string;
  readonly cachedFileAttachmentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly fetchOriginResponseWithBackoff: (
    url: string,
    options: RequestInit,
  ) => Promise<OriginFetchOutcome>;
}

interface TopicFilesPageResult {
  readonly documents: TopicCompanionDocuments | null;
  readonly hasMore: boolean;
  readonly rateLimited: boolean;
}

interface TopicFilePageCollectionInput {
  readonly spaceId: string;
  readonly topicId: string;
  readonly fallbackPageUrl: string;
  readonly template: GenericTopicTemplate;
  readonly fetchPage: (
    spaceId: string,
    topicId: string,
    page: number,
    fallbackPageUrl: string,
    template: GenericTopicTemplate,
  ) => Promise<TopicFilesPageResult>;
  readonly cachedFilesByTopicId: Map<string, TopicCompanionDocuments>;
}

async function collectTopicFilePages({
  spaceId,
  topicId,
  fallbackPageUrl,
  template,
  fetchPage,
  cachedFilesByTopicId,
}: TopicFilePageCollectionInput): Promise<{
  readonly documents: TopicCompanionDocuments | null;
  readonly rateLimited: boolean;
}> {
  const pageState: {
    page: number;
    hasMore: boolean;
    merged: TopicCompanionDocuments | null;
  } = { page: 1, hasMore: true, merged: null };

  while (pageState.hasMore && pageState.page <= MAX_TOPIC_FILE_PAGES) {
    const pageResult = await fetchPage(
      spaceId,
      topicId,
      pageState.page,
      fallbackPageUrl,
      template,
    );

    if (pageResult.rateLimited) {
      return { documents: null, rateLimited: true };
    }

    if (pageResult.documents) {
      pageState.merged =
        mergeTopicCompanionDocuments(pageState.merged, pageResult.documents) ??
        null;
    }

    pageState.hasMore = pageResult.hasMore;
    pageState.page += 1;
  }

  if (pageState.merged) {
    cachedFilesByTopicId.set(topicId, pageState.merged);
  }

  return { documents: pageState.merged ?? null, rateLimited: false };
}

function collectPayloadLinkedUrls(
  payload: unknown,
  fallbackPageUrl: string,
): string[] {
  const embedNode = nestedTopicField(payload, "featured_media_embed");
  const richText = extractRichTextField(payload);

  const embedUrls = embedNode
    ? extractLinkedUrlsFromJson(embedNode, fallbackPageUrl)
    : [];

  const bodyUrls = richText
    ? extractRichTextLinkedPostUrls(richText, fallbackPageUrl)
    : extractLinkedUrlsFromJson(payload, fallbackPageUrl);

  return [...embedUrls, ...bodyUrls]
    .filter((url, index, all) => all.indexOf(url) === index)
    .slice(0, MAX_PAYLOAD_LINKED_URLS);
}

export function createTopicFileProbe(dependencies: TopicFileProbeDependencies) {
  function documentsOnlyStream(
    fallbackPageUrl: string,
    documents: TopicCompanionDocuments,
  ): ProbedStream {
    return Object.freeze({
      url: "",
      mediaUrl: "",
      subtitles: Object.freeze([]),
      sourceUrl: fallbackPageUrl,
      documents,
    });
  }

  function optionalDocumentsStream(
    fallbackPageUrl: string,
    documents: TopicCompanionDocuments | null,
  ): ProbedStream | null {
    return documents ? documentsOnlyStream(fallbackPageUrl, documents) : null;
  }

  async function fetchTopicFilesPage(
    spaceId: string,
    topicId: string,
    page: number,
    fallbackPageUrl: string,
    template: GenericTopicTemplate,
  ): Promise<TopicFilesPageResult> {
    const filesUrl = new URL(
      `/internal_api/courses/${encodeURIComponent(spaceId)}/lessons/${encodeURIComponent(topicId)}/files?per_page=20&page=${page}`,
      location.origin,
    ).href;

    const outcome = await dependencies.fetchOriginResponseWithBackoff(
      filesUrl,
      {
        cache: "no-store",
        credentials: template.withCredentials ? "include" : "omit",
        headers: template.headers,
      },
    );

    if (outcome.rateLimited) {
      return { documents: null, hasMore: false, rateLimited: true };
    }

    if (!outcome.response) {
      return { documents: null, hasMore: false, rateLimited: false };
    }

    const parsed = tryParseJson(await outcome.response.text().catch(() => ""));

    if (!parsed) {
      return { documents: null, hasMore: false, rateLimited: false };
    }

    const extracted = extractTopicFileAttachments(parsed, fallbackPageUrl);

    return {
      documents: countTopicCompanionDocuments(extracted) > 0 ? extracted : null,
      hasMore: isObjectRecord(parsed) && parsed.has_next_page === true,
      rateLimited: false,
    };
  }

  async function fetchTopicFileAttachments(
    topicId: string,
    fallbackPageUrl: string,
    template: GenericTopicTemplate,
  ): Promise<{
    readonly documents: TopicCompanionDocuments | null;
    readonly rateLimited: boolean;
  }> {
    const cached = dependencies.cachedFileAttachmentsByTopicId.get(topicId);

    if (cached) {
      return { documents: cached, rateLimited: false };
    }

    const templateSpaceMatch = /\/internal_api\/courses\/(\d+)\//i.exec(
      template.url,
    );

    const spaceId = dependencies.spaceId() || templateSpaceMatch?.[1] || "";

    if (!spaceId || !/^\d+$/.test(topicId)) {
      return { documents: null, rateLimited: false };
    }

    return collectTopicFilePages({
      spaceId,
      topicId,
      fallbackPageUrl,
      template,
      fetchPage: fetchTopicFilesPage,
      cachedFilesByTopicId: dependencies.cachedFileAttachmentsByTopicId,
    });
  }

  return Object.freeze({
    collectPayloadLinkedUrls,
    documentsOnlyStream,
    optionalDocumentsStream,
    fetchTopicFilesPage,
    fetchTopicFileAttachments,
  });
}
