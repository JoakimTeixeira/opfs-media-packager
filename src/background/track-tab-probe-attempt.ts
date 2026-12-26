import {
  createIndexedQueue,
  type IndexedQueue,
} from "../lib/shared/indexed-queue.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { validatedDocumentsRecord } from "./document-validation.ts";
import {
  inspectProbeJob,
  normalizeSupplementaryProbeJobs,
} from "./track-probe-job.ts";
import type { TrackTabProbeDependencies } from "./track-tab-probe-types.ts";
import type {
  ProbeJob,
  TrackProbeAttemptResult,
  TrackScan,
  TrackStreamSignal,
} from "./types.ts";
import {
  acquireRuleSlot,
  failedTrackProbeResult,
} from "./track-tab-probe-results.ts";
import { handleDocumentsOnlyProbeTopic } from "./track-tab-probe-documents.ts";
import { handleProbeDone } from "./track-tab-probe-completion.ts";

const TRACK_PROBE_RESPONSE_TIMEOUT_MS = 25_000;

export interface TrackProbeTopicPayload {
  readonly topicIndex: number;
  readonly id: string;
  readonly title: string;
  readonly sectionTitle: string;
  readonly url: string;
}

interface TrackProbeAttemptInput {
  readonly dependencies: TrackTabProbeDependencies;
  readonly scan: TrackScan;
  readonly scanId: string;
  readonly tabId: number;
  readonly frameId: number;
  readonly topicIndices: readonly number[];
  readonly tabUrl: string;
  readonly payload: readonly TrackProbeTopicPayload[];
}

interface TrackProbeProgress {
  activeWorkers: number;
  probeDone: boolean;
  rateLimited: boolean;
  unresolvedIndices: number[];
  unresolvedLinks: Record<string, string>;
  unresolvedLinkLists: Record<string, readonly string[]>;
  readonly inUseRuleSlots: Set<number>;
}

export interface TrackProbeAttemptRuntime {
  readonly dependencies: TrackTabProbeDependencies;
  readonly requestId: string;
  readonly scanId: string;
  readonly tabId: number;
  readonly frameId: number;
  readonly topicIndices: readonly number[];
  readonly scan: TrackScan;
  readonly tabUrl: string;
  readonly payload: readonly TrackProbeTopicPayload[];
  readonly inspectionQueue: IndexedQueue<ProbeJob>;
  readonly progress: TrackProbeProgress;
  readonly resolve: (result: TrackProbeAttemptResult) => void;
}

function resolveFailedProbeAttempt(
  runtime: TrackProbeAttemptRuntime,
  needsInject: boolean,
): void {
  const active = runtime.dependencies.activeHeadlessProbes.get(
    runtime.requestId,
  );

  if (active?.timeout !== null && active?.timeout !== undefined) {
    clearTimeout(active.timeout);
  }

  runtime.dependencies.activeHeadlessProbes.delete(runtime.requestId);

  runtime.resolve(
    Object.freeze({
      ...failedTrackProbeResult(runtime.topicIndices),
      needsInject,
    }),
  );
}

function finishProbeAttemptIfReady(runtime: TrackProbeAttemptRuntime): void {
  const { progress, inspectionQueue, dependencies, requestId } = runtime;

  if (
    !progress.probeDone ||
    progress.activeWorkers > 0 ||
    inspectionQueue.hasPending()
  ) {
    return;
  }

  const active = dependencies.activeHeadlessProbes.get(requestId);

  if (!active) {
    return;
  }

  if (active.timeout !== null) {
    clearTimeout(active.timeout);
  }

  dependencies.activeHeadlessProbes.delete(requestId);

  runtime.resolve(
    Object.freeze({
      ok: true,
      needsInject: false,
      rateLimited: progress.rateLimited,
      unresolvedIndices: progress.unresolvedIndices,
      unresolvedLinks: progress.unresolvedLinks,
      unresolvedLinkLists: progress.unresolvedLinkLists,
    }),
  );
}

function pumpProbeInspections(runtime: TrackProbeAttemptRuntime): void {
  const { progress, inspectionQueue, dependencies } = runtime;

  while (
    progress.activeWorkers < dependencies.inspectConcurrency &&
    inspectionQueue.hasPending()
  ) {
    const job = inspectionQueue.take();

    if (!job) {
      break;
    }

    progress.activeWorkers += 1;

    const ruleSlot = acquireRuleSlot(
      progress.inUseRuleSlots,
      dependencies.inspectConcurrency,
      dependencies.workerRuntime,
    );

    const slotRuleId = dependencies.mediaAuthorizationRuleId + 1 + ruleSlot;

    inspectProbeJob({
      job,
      scan: runtime.scan,
      scanId: runtime.scanId,
      sourceUrl: runtime.tabUrl,
      tabId: runtime.tabId,
      ruleId: slotRuleId,
      incrementCheckedTopicCount: dependencies.incrementCheckedTopicCount,
      storeDiscoveredTopic: dependencies.storeDiscoveredTopic,
      storeDiscoveredTopicAndAdvance:
        dependencies.storeDiscoveredTopicAndAdvance,
      documentsOnlyStream: dependencies.documentsOnlyStream,
      buildProbedStream: dependencies.buildProbedStream,
      resolveEmbedPlayerStream: dependencies.resolveEmbedPlayerStream,
    })
      .catch(() =>
        job.partial
          ? null
          : dependencies.incrementCheckedTopicCount(runtime.scanId),
      )
      .finally(() => {
        chrome.declarativeNetRequest
          .updateSessionRules({ removeRuleIds: [slotRuleId] })
          .catch(() => {});

        progress.inUseRuleSlots.delete(ruleSlot);
        progress.activeWorkers -= 1;
        pumpProbeInspections(runtime);
        finishProbeAttemptIfReady(runtime);
      });
  }
}

function resetProbeAttemptTimeout(runtime: TrackProbeAttemptRuntime): void {
  const active = runtime.dependencies.activeHeadlessProbes.get(
    runtime.requestId,
  );

  if (!active) {
    return;
  }

  if (active.timeout !== null) {
    clearTimeout(active.timeout);
  }

  active.timeout = setTimeout(() => {
    if (!runtime.dependencies.activeHeadlessProbes.delete(runtime.requestId)) {
      return;
    }

    runtime.resolve(
      Object.freeze({
        ...failedTrackProbeResult(runtime.topicIndices),
        needsInject: false,
      }),
    );
  }, TRACK_PROBE_RESPONSE_TIMEOUT_MS);
}

function handleProbeTopic(
  runtime: TrackProbeAttemptRuntime,
  topicIndex: number,
  stream: TrackStreamSignal | null,
  partial = false,
): void {
  resetProbeAttemptTimeout(runtime);

  const rawUrl =
    safeMediaUrl(stream?.mediaUrl) || safeMediaUrl(stream?.url) || "";

  const embedUrl = normalizeEmbedPlayerUrl(stream?.embedUrl) || "";
  const documents = validatedDocumentsRecord(stream?.documents);
  const { dependencies } = runtime;

  if (
    documents &&
    handleDocumentsOnlyProbeTopic(
      {
        dependencies,
        scanId: runtime.scanId,
        tabUrl: runtime.tabUrl,
        progress: runtime.progress,
        finish: () => finishProbeAttemptIfReady(runtime),
      },
      topicIndex,
      stream,
      partial,
      documents,
    )
  ) {
    return;
  }

  if (handleProbeTopicWithoutMedia(runtime, rawUrl, embedUrl, partial)) {
    return;
  }

  enqueueProbeInspection(runtime, {
    topicIndex,
    stream,
    rawUrl,
    embedUrl,
    documents,
    partial,
  });
}

function handleProbeTopicWithoutMedia(
  runtime: TrackProbeAttemptRuntime,
  rawUrl: string,
  embedUrl: string,
  partial: boolean,
): boolean {
  if (rawUrl || embedUrl) {
    return false;
  }

  if (!partial) {
    runtime.dependencies
      .incrementCheckedTopicCount(runtime.scanId)
      .catch(() => {});
  }

  return true;
}

interface EnqueueProbeInspectionInput {
  readonly topicIndex: number;
  readonly stream: TrackStreamSignal | null;
  readonly rawUrl: string;
  readonly embedUrl: string;
  readonly documents: ReturnType<typeof validatedDocumentsRecord>;
  readonly partial: boolean;
}

function enqueueProbeInspection(
  runtime: TrackProbeAttemptRuntime,
  input: EnqueueProbeInspectionInput,
): void {
  const { topicIndex, stream, rawUrl, embedUrl, documents, partial } = input;

  const supplementaryStreams = normalizeSupplementaryProbeJobs(
    stream?.supplementaryStreams,
  );

  runtime.inspectionQueue.enqueue({
    topicIndex,
    rawUrl,
    ...(embedUrl ? { embedUrl } : {}),
    subtitles: Array.isArray(stream?.subtitles) ? stream.subtitles : [],
    linkedTitle:
      typeof stream?.linkedTitle === "string" ? stream.linkedTitle : "",
    sourceUrl: safeMediaUrl(stream?.sourceUrl) || "",
    ...(documents ? { documents } : {}),
    ...(partial ? { partial: true } : {}),
    ...(supplementaryStreams.length ? { supplementaryStreams } : {}),
  });

  pumpProbeInspections(runtime);
}

function sendTrackProbeRequest(runtime: TrackProbeAttemptRuntime): void {
  resetProbeAttemptTimeout(runtime);

  chrome.tabs
    .sendMessage(
      runtime.tabId,
      {
        type: "probe-track-topics",
        requestId: runtime.requestId,
        items: runtime.payload,
      },
      { frameId: runtime.frameId },
    )
    .catch(() => null)
    .then((rawAck: unknown) => {
      const acknowledgement = externalRecord(rawAck);

      if (acknowledgement?.ok) {
        return;
      }

      resolveFailedProbeAttempt(
        runtime,
        acknowledgement?.reason === "probe-not-ready",
      );
    })
    .catch(() => resolveFailedProbeAttempt(runtime, false));
}

export function runTrackProbeAttempt(
  input: TrackProbeAttemptInput,
): Promise<TrackProbeAttemptResult> {
  const { dependencies, scanId, tabId, frameId } = input;
  const requestId = crypto.randomUUID();

  return new Promise((resolve) => {
    const runtime: TrackProbeAttemptRuntime = {
      ...input,
      requestId,
      inspectionQueue: createIndexedQueue<ProbeJob>(),
      progress: {
        activeWorkers: 0,
        probeDone: false,
        rateLimited: false,
        unresolvedIndices: [],
        unresolvedLinks: {},
        unresolvedLinkLists: {},
        inUseRuleSlots: new Set<number>(),
      },
      resolve,
    };

    dependencies.activeHeadlessProbes.set(requestId, {
      scanId,
      tabId,
      frameId,
      timeout: null,
      onTopic(topicIndex, stream, partial = false) {
        handleProbeTopic(runtime, topicIndex, stream, partial);
      },
      onDone(
        unresolvedIndices,
        unresolvedLinks = {},
        rateLimited = false,
        unresolvedLinkLists = {},
      ) {
        handleProbeDone(
          runtime,
          unresolvedIndices,
          finishProbeAttemptIfReady,
          unresolvedLinks,
          rateLimited,
          unresolvedLinkLists,
        );
      },
    });

    sendTrackProbeRequest(runtime);
  });
}
