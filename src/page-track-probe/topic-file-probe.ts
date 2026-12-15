import type { ExternalValue } from "../lib/security/external-values.ts";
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

interface TopicFileProbeDependencies {
  readonly spaceId: () => string;
  readonly cachedFileAttachmentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly fetchOriginResponseWithBackoff: (
    url: string,
    options: RequestInit,
  ) => Promise<OriginFetchOutcome>;
}

export function createTopicFileProbe(dependencies: TopicFileProbeDependencies) {
  function collectPayloadLinkedUrls(
    payload: ExternalValue,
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
      .slice(0, 5);
  }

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
  ): Promise<{
    readonly documents: TopicCompanionDocuments | null;
    readonly hasMore: boolean;
    readonly rateLimited: boolean;
  }> {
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

    const pageState: {
      page: number;
      hasMore: boolean;
      merged: TopicCompanionDocuments | undefined;
    } = { page: 1, hasMore: true, merged: undefined };

    while (pageState.hasMore && pageState.page <= 5) {
      const pageResult = await fetchTopicFilesPage(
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
        pageState.merged = mergeTopicCompanionDocuments(
          pageState.merged,
          pageResult.documents,
        );
      }

      pageState.hasMore = pageResult.hasMore;
      pageState.page += 1;
    }

    if (pageState.merged) {
      dependencies.cachedFileAttachmentsByTopicId.set(
        topicId,
        pageState.merged,
      );
    }

    return { documents: pageState.merged ?? null, rateLimited: false };
  }

  return Object.freeze({
    collectPayloadLinkedUrls,
    documentsOnlyStream,
    optionalDocumentsStream,
    fetchTopicFilesPage,
    fetchTopicFileAttachments,
  });
}
