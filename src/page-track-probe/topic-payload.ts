import {
  countTopicCompanionDocuments,
  emptyTopicCompanionDocuments,
  extractFeaturedMediaEmbed,
  extractQuizMarkdown,
  extractTopicCompanionDocumentsFromLinksAndHtml,
  extractTopicCompanionDocumentsFromRichText,
  withEmbeddedVideoMarkdown,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { isEmbeddedVideoPlayerUrl } from "../lib/media/embed-player.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import { firstStringField } from "./subtitle-records.ts";
import { extractPropsTitle, isObjectRecord } from "./link-extraction.ts";

export function nestedTopicField(
  payload: ExternalValue,
  field: string,
): ExternalValue {
  if (!isObjectRecord(payload)) {
    return null;
  }

  const item = isObjectRecord(payload.lesson) ? payload.lesson : null;
  const post = isObjectRecord(payload.post) ? payload.post : null;

  return payload[field] ?? item?.[field] ?? post?.[field] ?? null;
}

const GENERIC_ITEM_KEYS: readonly string[] = [
  "rich_text_body",
  "tiptap_body",
  "serialized_rich_text_body",
  "featured_media",
  "featured_media_embed",
  "quiz",
];

function recordHasGenericTopicKey(
  record: Record<string, ExternalValue>,
): boolean {
  return GENERIC_ITEM_KEYS.some((key) => key in record);
}

export function looksLikeGenericTopicPayload(parsed: ExternalValue): boolean {
  if (!isObjectRecord(parsed)) {
    return false;
  }

  if (recordHasGenericTopicKey(parsed)) {
    return true;
  }

  const item = isObjectRecord(parsed.lesson) ? parsed.lesson : null;
  const post = isObjectRecord(parsed.post) ? parsed.post : null;

  return Boolean(
    (item && recordHasGenericTopicKey(item)) ||
    (post && recordHasGenericTopicKey(post)),
  );
}

function hasUsableRichTextValue(value: ExternalValue): boolean {
  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  return isObjectRecord(value) && Object.keys(value).length > 0;
}

export function extractRichTextField(payload: ExternalValue): ExternalValue {
  for (const key of [
    "rich_text_body",
    "tiptap_body",
    "serialized_rich_text_body",
  ]) {
    const candidate = nestedTopicField(payload, key);

    if (hasUsableRichTextValue(candidate)) {
      return candidate;
    }
  }

  return null;
}

function withQuizMarkdown(
  base: TopicCompanionDocuments | null,
  quizMarkdown: string,
): TopicCompanionDocuments | null {
  if (!quizMarkdown) {
    return base;
  }

  if (!base) {
    return Object.freeze({
      ...emptyTopicCompanionDocuments(),
      markdown: quizMarkdown,
    });
  }

  const combinedMarkdown = base.markdown.trim()
    ? `${base.markdown.trimEnd()}\n\n${quizMarkdown}`
    : quizMarkdown;

  return Object.freeze({ ...base, markdown: combinedMarkdown });
}

function extractBodyHtmlField(payload: Record<string, ExternalValue>): string {
  const item = isObjectRecord(payload.lesson) ? payload.lesson : null;
  const post = isObjectRecord(payload.post) ? payload.post : null;

  return (
    firstStringField(payload, ["body_html", "body_trix_content"]) ||
    (item ? firstStringField(item, ["body_html", "body_trix_content"]) : "") ||
    (post ? firstStringField(post, ["body_html", "body_trix_content"]) : "")
  );
}

export function extractDocumentsFromPayload(
  payload: ExternalValue,
  title: string,
  pageUrl: string,
): TopicCompanionDocuments | null {
  if (!isObjectRecord(payload)) {
    return null;
  }

  const resolvedTitle = title.trim() || extractPropsTitle(payload);
  const quizMarkdown = extractQuizMarkdown(payload, resolvedTitle);
  const embeddedVideo = extractFeaturedMediaEmbed(payload, pageUrl);

  const markdownEmbeddedVideo =
    embeddedVideo && !isEmbeddedVideoPlayerUrl(embeddedVideo.url)
      ? embeddedVideo
      : null;

  const richTextBody = extractRichTextField(payload);

  if (richTextBody) {
    const richDocuments = extractTopicCompanionDocumentsFromRichText(
      richTextBody,
      {
        title: resolvedTitle,
        pageUrl,
        embeddedVideo: markdownEmbeddedVideo,
      },
    );

    if (countTopicCompanionDocuments(richDocuments) > 0) {
      return withQuizMarkdown(richDocuments, quizMarkdown);
    }
  }

  const bodyHtml = extractBodyHtmlField(payload);

  if (bodyHtml) {
    const htmlDocuments = extractTopicCompanionDocumentsFromLinksAndHtml({
      title: resolvedTitle,
      pageUrl,
      html: bodyHtml,
      embeddedVideo: markdownEmbeddedVideo,
    });

    if (countTopicCompanionDocuments(htmlDocuments) > 0) {
      return withQuizMarkdown(htmlDocuments, quizMarkdown);
    }
  }

  const videoOnlyDocuments = markdownEmbeddedVideo
    ? withEmbeddedVideoMarkdown(
        emptyTopicCompanionDocuments(),
        markdownEmbeddedVideo,
        resolvedTitle,
      )
    : null;

  const usableVideoDocs =
    videoOnlyDocuments && countTopicCompanionDocuments(videoOnlyDocuments) > 0
      ? videoOnlyDocuments
      : null;

  return withQuizMarkdown(usableVideoDocs, quizMarkdown);
}
