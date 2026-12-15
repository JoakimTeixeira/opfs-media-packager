import {
  externalRecord,
  type ExternalRecord,
} from "../lib/security/external-values.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { isTrustedTrackFrameSender } from "../lib/security/extension-messages.ts";
import type {
  ActiveHeadlessProbe,
  HiddenFrameProbe,
  RuntimeMessageHandler,
  TrackStreamSignal,
} from "./types.ts";

interface TrackProbeMessageDependencies {
  readonly hiddenFrameProbes: Map<string, HiddenFrameProbe>;
  readonly hiddenFrameKey: (tabId: number, frameId: number) => string;
  readonly recordTrackStream: (
    tabId: number,
    stream: TrackStreamSignal,
    frameId: number,
  ) => Promise<void>;
  readonly resolveActiveHeadlessProbe: (
    message: ExternalRecord,
    sender: chrome.runtime.MessageSender,
  ) => ActiveHeadlessProbe | null;
}

export function createTrackProbeMessageHandlers({
  hiddenFrameProbes,
  hiddenFrameKey,
  recordTrackStream,
  resolveActiveHeadlessProbe,
}: TrackProbeMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  return Object.freeze({
    "page-track-stream"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      if (!validTabId(tabId)) {
        return false;
      }

      const frameId = sender.frameId ?? 0;

      const isRegisteredProbeFrame =
        sender.id === chrome.runtime.id &&
        validTabId(frameId) &&
        hiddenFrameProbes.has(hiddenFrameKey(tabId, frameId));

      if (
        !isRegisteredProbeFrame &&
        !isTrustedTrackFrameSender(sender, chrome.runtime.id)
      ) {
        return false;
      }

      const stream = (externalRecord(message.stream) ||
        {}) as TrackStreamSignal;

      const pageUrl =
        typeof message.pageUrl === "string"
          ? safeMediaUrl(message.pageUrl)
          : null;

      const frameProbe = isRegisteredProbeFrame
        ? hiddenFrameProbes.get(hiddenFrameKey(tabId, frameId))
        : null;

      if (
        !pageUrl ||
        sender.url !== pageUrl ||
        (isRegisteredProbeFrame
          ? !frameProbe || stream.sourceUrl !== frameProbe.sourceUrl
          : stream.sourceUrl && stream.sourceUrl !== pageUrl)
      ) {
        sendResponse({ ok: false });

        return false;
      }

      chrome.tabs
        .get(tabId)
        .then((tab) => {
          if (!isRegisteredProbeFrame && tab.url !== pageUrl) {
            return false;
          }

          return recordTrackStream(tabId, stream, frameId).then(() => true);
        })
        .then((accepted) => sendResponse({ ok: accepted === true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "track-topic-probed"(message, sender, sendResponse) {
      const active = resolveActiveHeadlessProbe(message, sender);
      const topicIndex = message.topicIndex;

      if (
        active &&
        typeof topicIndex === "number" &&
        Number.isInteger(topicIndex)
      ) {
        active.onTopic(
          topicIndex,
          (externalRecord(message.stream) as TrackStreamSignal | null) || null,
          message.partial === true,
        );

        sendResponse({ ok: true });

        return false;
      }

      sendResponse({ ok: false });

      return false;
    },
    "track-topics-probe-done"(message, sender, sendResponse) {
      const active = resolveActiveHeadlessProbe(message, sender);

      if (!active) {
        sendResponse({ ok: false });

        return false;
      }

      active.onDone(
        Array.isArray(message.unresolvedIndices)
          ? message.unresolvedIndices
          : [],
        externalRecord(message.unresolvedLinks) || {},
        message.rateLimited === true,
        externalRecord(message.unresolvedLinkLists) || {},
      );

      sendResponse({ ok: true });

      return false;
    },
  });
}
