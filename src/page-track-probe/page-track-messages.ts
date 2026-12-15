import {
  countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import type { ProbedStream } from "./types.ts";

export function createPageTrackMessages() {
  function emitPageTopicDocuments(documents: TopicCompanionDocuments): void {
    if (!countTopicCompanionDocuments(documents)) {
      return;
    }

    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "page-topic-documents",
        pageUrl: location.href,
        documents,
      },
      location.origin,
    );
  }

  function emitCurrentTrackStream(
    stream: Pick<ProbedStream, "url" | "mediaUrl" | "embedUrl">,
  ): void {
    if (!stream.url && !stream.mediaUrl && !stream.embedUrl) {
      return;
    }

    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "track-stream",
        pageUrl: location.href,
        stream: {
          url: stream.url,
          mediaUrl: stream.mediaUrl,
          ...(stream.embedUrl ? { embedUrl: stream.embedUrl } : {}),
        },
      },
      location.origin,
    );
  }

  return Object.freeze({ emitPageTopicDocuments, emitCurrentTrackStream });
}
