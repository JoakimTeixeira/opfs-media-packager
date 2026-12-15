import { extractDocumentsFromPayload } from "./topic-payload.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import { firstStringField } from "./subtitle-records.ts";
import { isObjectRecord } from "./link-extraction.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type {
  HeadlessProbeResult,
  ObservedState,
  ProbedStream,
} from "./types.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

interface SpacePostDetailDependencies {
  readonly observedState: ObservedState;
  readonly validIdentifierString: (rawValue: ExternalValue) => string;
  readonly resolveSpacePostPayload: (
    cacheKeys: readonly string[],
    payload: ExternalValue,
    title: string,
    pageUrl: string,
    includeEmptyResult: boolean,
  ) => HeadlessProbeResult | null;
  readonly emitPageTopicDocuments: (documents: TopicCompanionDocuments) => void;
  readonly emitCurrentTrackStream: (
    stream: Pick<ProbedStream, "url" | "mediaUrl" | "embedUrl">,
  ) => void;
}

export function createSpacePostDetailObserver({
  observedState,
  validIdentifierString,
  resolveSpacePostPayload,
  emitPageTopicDocuments,
  emitCurrentTrackStream,
}: SpacePostDetailDependencies) {
  const spacePostRoutePath = /^\/c\/([^/]+)\/(?!sections\/?$)([^/]+)\/?$/i;

  function observeCurrentSpacePostDetail(
    resolved: URL,
    parsed: ExternalValue,
  ): void {
    const postDetailMatch =
      /^\/internal_api\/spaces\/(\d+)\/posts\/([^/]+)\/?$/i.exec(
        resolved.pathname,
      );

    if (!postDetailMatch || !isObjectRecord(parsed)) {
      return;
    }

    observedState.spaceId = postDetailMatch[1];

    const currentPostRoute = spacePostRoutePath.exec(location.pathname);
    const detailSlug = decodeURIComponent(postDetailMatch[2]);

    if (
      !currentPostRoute ||
      decodeURIComponent(currentPostRoute[2]).toLowerCase() !==
        detailSlug.toLowerCase()
    ) {
      return;
    }

    const media = extractMediaFromJson(parsed);

    const postTitle = firstStringField(parsed, [
      "name",
      "display_title",
      "title",
    ]);

    const postId = validIdentifierString(parsed.id);

    const documents = extractDocumentsFromPayload(
      parsed,
      postTitle,
      location.href,
    );

    if (documents) {
      emitPageTopicDocuments(documents);
    }

    const resolvedOutcome = resolveSpacePostPayload(
      [postId, `post:${detailSlug.toLowerCase()}`],
      parsed,
      postTitle,
      location.href,
      false,
    );

    if (media.mediaUrl) {
      emitCurrentTrackStream({
        url: "",
        mediaUrl: media.mediaUrl,
      });

      return;
    }

    if (resolvedOutcome?.stream?.embedUrl) {
      emitCurrentTrackStream({
        url: "",
        mediaUrl: "",
        embedUrl: resolvedOutcome.stream.embedUrl,
      });
    }
  }

  return Object.freeze({ observeCurrentSpacePostDetail });
}
