import type { ExternalValue } from "../lib/security/external-values.ts";
import type { TrackOutline } from "../lib/track/track-plan.ts";
import type { PendingTrackProbe, WindowBridgeMessage } from "./types.ts";

interface WindowBridgeDependencies {
  readonly pendingMediaFetches: Set<string>;
  readonly pendingTrackProbes: Map<string, PendingTrackProbe>;
  readonly isCurrentPageMessage: (message: WindowBridgeMessage) => boolean;
  readonly isObjectRecord: (
    value: ExternalValue,
  ) => value is Record<string, ExternalValue>;
  readonly isTrackOutlinePayload: (
    value: ExternalValue,
  ) => value is TrackOutline;
  readonly publishTrackOutline: (outline: TrackOutline, force: boolean) => void;
  readonly sendMessage: (message: Record<string, ExternalValue>) => void;
}

export function installWindowBridge(
  dependencies: WindowBridgeDependencies,
): void {
  const {
    pendingMediaFetches,
    pendingTrackProbes,
    isCurrentPageMessage,
    isObjectRecord,
    isTrackOutlinePayload,
    publishTrackOutline,
    sendMessage,
  } = dependencies;

  const handlers: Readonly<
    Record<string, (data: WindowBridgeMessage) => void>
  > = Object.freeze({
    "fetch-media-result"(data) {
      if (
        typeof data.requestId !== "string" ||
        !pendingMediaFetches.delete(data.requestId)
      ) {
        return;
      }

      sendMessage({
        type: "page-media-result",
        requestId: data.requestId,
        response: data.response,
      });
    },
    "probe-track-topics-ack"(data) {
      if (typeof data.requestId !== "string") {
        return;
      }

      const pending = pendingTrackProbes.get(data.requestId);

      if (!pending || pending.ackDone) {
        return;
      }

      pending.ackDone = true;
      clearTimeout(pending.ackTimer);
      pending.sendResponse({ ok: true });
    },
    "track-topic-probed"(data) {
      if (
        typeof data.requestId !== "string" ||
        !pendingTrackProbes.has(data.requestId)
      ) {
        return;
      }

      sendMessage({
        type: "track-topic-probed",
        requestId: data.requestId,
        topicIndex: data.topicIndex,
        stream: data.stream || null,
        partial: data.partial === true,
      });
    },
    "track-topics-probe-done"(data) {
      if (
        typeof data.requestId !== "string" ||
        !pendingTrackProbes.delete(data.requestId)
      ) {
        return;
      }

      sendMessage({
        type: "track-topics-probe-done",
        requestId: data.requestId,
        unresolvedIndices: Array.isArray(data.unresolvedIndices)
          ? data.unresolvedIndices
          : [],
        unresolvedLinks:
          data.unresolvedLinks && typeof data.unresolvedLinks === "object"
            ? data.unresolvedLinks
            : {},
        unresolvedLinkLists:
          data.unresolvedLinkLists &&
          typeof data.unresolvedLinkLists === "object"
            ? data.unresolvedLinkLists
            : {},
        rateLimited: data.rateLimited === true,
      });
    },
    "track-stream"(data) {
      if (!isCurrentPageMessage(data)) {
        return;
      }

      sendMessage({
        type: "page-track-stream",
        stream: data.stream,
        pageUrl: data.pageUrl,
      });
    },
    "page-subtitle-tracks"(data) {
      if (
        !isCurrentPageMessage(data) ||
        !Array.isArray(data.tracks) ||
        !data.tracks.length
      ) {
        return;
      }

      sendMessage({
        type: "page-subtitle-tracks",
        tracks: data.tracks,
        pageUrl: data.pageUrl,
      });
    },
    "track-outline"(data) {
      if (!isTrackOutlinePayload(data.outline)) {
        return;
      }

      publishTrackOutline(data.outline, true);
    },
    "page-topic-documents"(data) {
      if (!isCurrentPageMessage(data) || !isObjectRecord(data.documents)) {
        return;
      }

      sendMessage({
        type: "page-topic-documents",
        documents: data.documents,
        sourceUrl: location.href,
        pageUrl: data.pageUrl,
      });
    },
  });

  window.addEventListener("message", (event: MessageEvent<ExternalValue>) => {
    const data: WindowBridgeMessage | null = isObjectRecord(event.data)
      ? event.data
      : null;

    if (
      event.source !== globalThis.self ||
      event.origin !== location.origin ||
      data?.source !== "opfs-media-packager"
    ) {
      return;
    }

    const handler =
      typeof data.type === "string" && Object.hasOwn(handlers, data.type)
        ? handlers[data.type]
        : null;

    if (handler) {
      handler(data);
    }
  });
}
