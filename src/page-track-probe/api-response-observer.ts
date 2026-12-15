import type { ProbedStream } from "./types.ts";

interface ApiResponseObserverDependencies {
  readonly decodeApiTrackEnvelope: (
    body: string,
    topicId?: string,
  ) => Promise<{ readonly stream: ProbedStream | null }>;
  readonly emitCurrentTrackStream: (
    stream: Pick<ProbedStream, "url" | "mediaUrl" | "embedUrl">,
  ) => void;
}

export function createApiResponseObserver({
  decodeApiTrackEnvelope,
  emitCurrentTrackStream,
}: ApiResponseObserverDependencies) {
  async function inspectApiTrackResponse(
    text: string,
    topicId?: string,
  ): Promise<void> {
    const { stream } = await decodeApiTrackEnvelope(text, topicId);

    if (stream) {
      emitCurrentTrackStream(stream);
    }
  }

  function copyHeaders(
    source: HeadersInit | undefined,
  ): Readonly<Record<string, string>> {
    const copiedHeaders: Record<string, string> = {};

    if (!source) {
      return Object.freeze(copiedHeaders);
    }

    try {
      for (const [key, value] of new Headers(source)) {
        copiedHeaders[key] = value;
      }
    } catch {
      // Ignore non-standard header shapes.
    }

    return Object.freeze(copiedHeaders);
  }

  return Object.freeze({ inspectApiTrackResponse, copyHeaders });
}
