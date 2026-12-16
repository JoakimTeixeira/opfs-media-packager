import { extractDocumentsFromPayload } from "./topic-payload.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import { cleanLinkedPageTitle, isObjectRecord } from "./link-extraction.ts";

import type { GenericPayloadOutcome, LinkedTopicApiResult } from "./types.ts";

function linkedTopicTitle(payload: unknown): string {
  const record = isObjectRecord(payload) ? payload : null;
  const nestedTopic = isObjectRecord(record?.lesson) ? record.lesson : null;
  const nestedPost = isObjectRecord(record?.post) ? record.post : null;

  const rawTitle = firstNonEmptyTitle(
    record?.name,
    record?.title,
    nestedTopic?.name,
    nestedPost?.name,
  );

  return cleanLinkedPageTitle(rawTitle);
}

function firstNonEmptyTitle(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate) {
      return candidate;
    }
  }

  return "";
}

export function linkedTopicApiResult(
  parsed: URL,
  fetched: GenericPayloadOutcome,
): LinkedTopicApiResult {
  if (fetched.rateLimited || !fetched.payload) {
    return Object.freeze({ stream: null, rateLimited: fetched.rateLimited });
  }

  const media = extractMediaFromJson(fetched.payload);
  const linkedTitle = linkedTopicTitle(fetched.payload);

  const documents = extractDocumentsFromPayload(
    fetched.payload,
    linkedTitle,
    parsed.href,
  );

  if (!media.mediaUrl && !documents) {
    return Object.freeze({ stream: null, rateLimited: false });
  }

  return Object.freeze({
    stream: Object.freeze({
      url: "",
      mediaUrl: media.mediaUrl,
      subtitles: media.subtitles,
      linkedTitle,
      sourceUrl: parsed.href,
      ...(documents ? { documents } : {}),
    }),
    rateLimited: false,
  });
}
