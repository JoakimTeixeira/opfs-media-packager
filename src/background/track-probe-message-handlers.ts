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
  readonly recordPageDirectVideo: (
    tabId: number,
    pageUrl: string,
    url: string,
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
  recordPageDirectVideo,
  resolveActiveHeadlessProbe,
}: TrackProbeMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  function isRegisteredProbeFrame(
    sender: chrome.runtime.MessageSender,
    tabId: number,
    frameId: number,
  ): boolean {
    return (
      sender.id === chrome.runtime.id &&
      validTabId(frameId) &&
      hiddenFrameProbes.has(hiddenFrameKey(tabId, frameId))
    );
  }

  function streamSourceMatchesFrame(
    isRegisteredFrame: boolean,
    tabId: number,
    frameId: number,
    pageUrl: string | null,
    stream: TrackStreamSignal,
  ): boolean {
    if (!isRegisteredFrame) {
      return !stream.sourceUrl || stream.sourceUrl === pageUrl;
    }

    const frameProbe = hiddenFrameProbes.get(hiddenFrameKey(tabId, frameId));

    return Boolean(frameProbe && stream.sourceUrl === frameProbe.sourceUrl);
  }

  return Object.freeze({
    "page-direct-video"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;
      const pageUrl = safeMediaUrl(sender.url);
      const url = safeMediaUrl(message.url);

      const trustedMainFrame =
        sender.id === chrome.runtime.id && sender.frameId === 0;

      if (!trustedMainFrame || !validTabId(tabId)) {
        sendResponse({ ok: false });

        return false;
      }

      if (!pageUrl || !url) {
        sendResponse({ ok: false });

        return false;
      }

      recordPageDirectVideo(tabId, pageUrl, url)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "page-track-stream"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      if (!validTabId(tabId)) {
        return false;
      }

      const frameId = sender.frameId ?? 0;

      const isRegisteredProbeFrameForTab = isRegisteredProbeFrame(
        sender,
        tabId,
        frameId,
      );

      if (
        !isRegisteredProbeFrameForTab &&
        !isTrustedTrackFrameSender(sender, chrome.runtime.id)
      ) {
        return false;
      }

      const stream: TrackStreamSignal = externalRecord(message.stream) || {};

      const pageUrl =
        typeof message.pageUrl === "string"
          ? safeMediaUrl(message.pageUrl)
          : null;

      if (
        !pageUrl ||
        sender.url !== pageUrl ||
        !streamSourceMatchesFrame(
          isRegisteredProbeFrameForTab,
          tabId,
          frameId,
          pageUrl,
          stream,
        )
      ) {
        sendResponse({ ok: false });

        return false;
      }

      void respondWithAcceptedTrackStream({
        tabId,
        pageUrl,
        frameId,
        isRegisteredProbeFrame: isRegisteredProbeFrameForTab,
        stream,
        recordTrackStream,
        sendResponse,
      });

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
          externalRecord(message.stream),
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

interface AcceptedTrackStreamInput {
  readonly tabId: number;
  readonly pageUrl: string;
  readonly frameId: number;
  readonly isRegisteredProbeFrame: boolean;
  readonly stream: TrackStreamSignal;
  readonly recordTrackStream: TrackProbeMessageDependencies["recordTrackStream"];
  readonly sendResponse: (response: { ok: boolean }) => void;
}

async function respondWithAcceptedTrackStream({
  tabId,
  pageUrl,
  frameId,
  isRegisteredProbeFrame,
  stream,
  recordTrackStream,
  sendResponse,
}: AcceptedTrackStreamInput): Promise<void> {
  try {
    const tab = await chrome.tabs.get(tabId);

    if (!isRegisteredProbeFrame && tab.url !== pageUrl) {
      sendResponse({ ok: false });

      return;
    }

    await recordTrackStream(tabId, stream, frameId);
    sendResponse({ ok: true });
  } catch {
    sendResponse({ ok: false });
  }
}
