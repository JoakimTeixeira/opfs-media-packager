import {
  externalRecord,
  type ExternalValue,
} from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { validatedDocumentsRecord } from "./document-validation.ts";
import { inspectProbeJob } from "./track-probe-job.ts";
import type { TrackTabProbeDependencies } from "./track-tab-probe-types.ts";
import type {
  ProbeJob,
  TrackProbeAttemptResult,
  TrackProbeResult,
} from "./types.ts";

export function createTrackTabProbe({
  getTrackScan,
  activeHeadlessProbes,
  buildProbedStream,
  resolveEmbedPlayerStream,
  incrementCheckedTopicCount,
  storeDiscoveredTopic,
  documentsOnlyStream,
  inspectConcurrency,
  mediaAuthorizationRuleId,
  workerRuntime,
  ensureMainWorldProbeInjected,
}: TrackTabProbeDependencies) {
  async function probeTrackTopicsInTab(
    scanId: string,
    tabId: number,
    topicIndices: readonly number[],
    frameId = 0,
    allowInjectRetry = true,
  ): Promise<TrackProbeResult> {
    if (!topicIndices.length) {
      return {
        ok: true,
        rateLimited: false,
        unresolvedIndices: [],
        unresolvedLinks: {},
        unresolvedLinkLists: {},
      };
    }

    const scan = await getTrackScan(scanId);

    if (!scan || scan.status !== "scanning") {
      return {
        ok: false,
        rateLimited: false,
        unresolvedIndices: [],
        unresolvedLinks: {},
        unresolvedLinkLists: {},
      };
    }

    const tab = await chrome.tabs.get(tabId).catch(() => null);

    if (!tab?.url) {
      return {
        ok: false,
        rateLimited: false,
        unresolvedIndices: [...topicIndices],
        unresolvedLinks: {},
        unresolvedLinkLists: {},
      };
    }

    const tabUrl = tab.url;
    const requestId = crypto.randomUUID();

    const payload = topicIndices.map((topicIndex) => ({
      topicIndex,
      id: scan.topics[topicIndex].id,
      title: scan.topics[topicIndex].fileTitle,
      sectionTitle: scan.topics[topicIndex].folderPath.at(-1) || "",
      url: scan.topics[topicIndex].url,
    }));

    const attemptResult = await new Promise<TrackProbeAttemptResult>(
      (resolve) => {
        const inspectionQueue: ProbeJob[] = [];

        const probeState: {
          activeWorkers: number;
          probeDone: boolean;
          rateLimited: boolean;
          unresolvedIndices: number[];
          unresolvedLinks: Record<string, string>;
          unresolvedLinkLists: Record<string, readonly string[]>;
        } = {
          activeWorkers: 0,
          probeDone: false,
          rateLimited: false,
          unresolvedIndices: [],
          unresolvedLinks: {},
          unresolvedLinkLists: {},
        };

        const finishIfReady = (): void => {
          if (
            !probeState.probeDone ||
            probeState.activeWorkers > 0 ||
            inspectionQueue.length > 0
          ) {
            return;
          }

          const active = activeHeadlessProbes.get(requestId);

          if (!active) return;
          if (active.timeout !== null) clearTimeout(active.timeout);
          activeHeadlessProbes.delete(requestId);

          resolve(
            Object.freeze({
              ok: true,
              needsInject: false,
              rateLimited: probeState.rateLimited,
              unresolvedIndices: probeState.unresolvedIndices,
              unresolvedLinks: probeState.unresolvedLinks,
              unresolvedLinkLists: probeState.unresolvedLinkLists,
            }),
          );
        };

        const pumpInspections = (): void => {
          while (
            probeState.activeWorkers < inspectConcurrency &&
            inspectionQueue.length > 0
          ) {
            const job = inspectionQueue.shift();

            if (!job) break;
            probeState.activeWorkers += 1;

            const slotRuleId =
              mediaAuthorizationRuleId +
              1 +
              (workerRuntime.nextAuthorizationSlot++ % inspectConcurrency);

            inspectProbeJob({
              job,
              scan,
              scanId,
              sourceUrl: tabUrl,
              tabId,
              ruleId: slotRuleId,
              incrementCheckedTopicCount,
              storeDiscoveredTopic,
              documentsOnlyStream,
              buildProbedStream,
              resolveEmbedPlayerStream,
            })
              .catch(() =>
                job.partial ? null : incrementCheckedTopicCount(scanId),
              )
              .finally(() => {
                chrome.declarativeNetRequest
                  .updateSessionRules({ removeRuleIds: [slotRuleId] })
                  .catch(() => {});

                probeState.activeWorkers -= 1;
                pumpInspections();
                finishIfReady();
              });
          }
        };

        const resetTimeout = (): void => {
          const entry = activeHeadlessProbes.get(requestId);

          if (!entry) return;
          if (entry.timeout !== null) clearTimeout(entry.timeout);

          entry.timeout = setTimeout(() => {
            if (!activeHeadlessProbes.delete(requestId)) return;

            resolve(
              Object.freeze({
                ok: false,
                needsInject: false,
                rateLimited: false,
                unresolvedIndices: [...topicIndices],
                unresolvedLinks: {},
                unresolvedLinkLists: {},
              }),
            );
          }, 25000);
        };

        activeHeadlessProbes.set(requestId, {
          scanId,
          tabId,
          frameId,
          timeout: null,
          onTopic(topicIndex, stream, partial = false) {
            resetTimeout();

            const rawUrl =
              safeMediaUrl(stream?.mediaUrl) || safeMediaUrl(stream?.url) || "";

            const embedUrl = normalizeEmbedPlayerUrl(stream?.embedUrl) || "";
            const documents = validatedDocumentsRecord(stream?.documents);

            if (!rawUrl && !embedUrl && documents) {
              const linkedTitle =
                typeof stream?.linkedTitle === "string"
                  ? stream.linkedTitle
                  : "";

              probeState.activeWorkers += 1;

              storeDiscoveredTopic(
                scanId,
                topicIndex,
                documentsOnlyStream(
                  topicIndex,
                  safeMediaUrl(stream?.sourceUrl) || tabUrl,
                  documents,
                  linkedTitle,
                ),
                !partial,
              )
                .catch(() =>
                  partial ? null : incrementCheckedTopicCount(scanId),
                )
                .finally(() => {
                  probeState.activeWorkers -= 1;
                  finishIfReady();
                });

              return;
            }

            if (!rawUrl && !embedUrl) {
              if (!partial) incrementCheckedTopicCount(scanId).catch(() => {});

              return;
            }

            inspectionQueue.push({
              topicIndex,
              rawUrl,
              ...(embedUrl ? { embedUrl } : {}),
              subtitles: Array.isArray(stream?.subtitles)
                ? stream.subtitles
                : [],
              linkedTitle:
                typeof stream?.linkedTitle === "string"
                  ? stream.linkedTitle
                  : "",
              sourceUrl: safeMediaUrl(stream?.sourceUrl) || "",
              ...(documents ? { documents } : {}),
              ...(partial ? { partial: true } : {}),
            });

            pumpInspections();
          },
          onDone(
            unresolvedIndices,
            unresolvedLinks = {},
            rateLimited = false,
            unresolvedLinkLists = {},
          ) {
            probeState.probeDone = true;
            probeState.rateLimited = Boolean(rateLimited);

            probeState.unresolvedIndices = unresolvedIndices.filter(
              (index): index is number =>
                typeof index === "number" &&
                Number.isInteger(index) &&
                index >= 0 &&
                index < scan.topics.length,
            );

            probeState.unresolvedLinks = Object.fromEntries(
              Object.entries(unresolvedLinks || {})
                .map(([key, value]): readonly [string, string | null] => [
                  key,
                  safeMediaUrl(value),
                ])
                .filter((entry): entry is readonly [string, string] =>
                  Boolean(entry[1]),
                ),
            );

            probeState.unresolvedLinkLists = Object.fromEntries(
              Object.entries(unresolvedLinkLists || {})
                .map(([key, value]): readonly [string, readonly string[]] => [
                  key,
                  Array.isArray(value)
                    ? value
                        .map((item) => safeMediaUrl(item))
                        .filter((item): item is string => Boolean(item))
                        .slice(0, 5)
                    : [],
                ])
                .filter(([, list]) => list.length > 0),
            );

            finishIfReady();
          },
        });

        resetTimeout();

        chrome.tabs
          .sendMessage(
            tabId,
            {
              type: "probe-track-topics",
              requestId,
              items: payload,
            },
            { frameId },
          )
          .catch(() => null)
          .then((rawAck: ExternalValue) => {
            const ack = externalRecord(rawAck);

            if (ack?.ok) return;
            const entry = activeHeadlessProbes.get(requestId);

            if (entry && entry.timeout !== null) clearTimeout(entry.timeout);
            activeHeadlessProbes.delete(requestId);

            resolve(
              Object.freeze({
                ok: false,
                needsInject: ack?.reason === "probe-not-ready",
                rateLimited: false,
                unresolvedIndices: [...topicIndices],
                unresolvedLinks: {},
                unresolvedLinkLists: {},
              }),
            );
          });
      },
    );

    if (
      !attemptResult.ok &&
      attemptResult.needsInject &&
      allowInjectRetry &&
      frameId === 0
    ) {
      const injected = await ensureMainWorldProbeInjected(tabId);

      if (injected) {
        return probeTrackTopicsInTab(scanId, tabId, topicIndices, 0, false);
      }
    }

    return Object.freeze({
      ok: attemptResult.ok,
      rateLimited: Boolean(attemptResult.rateLimited),
      unresolvedIndices: attemptResult.unresolvedIndices,
      unresolvedLinks: attemptResult.unresolvedLinks,
      unresolvedLinkLists: attemptResult.unresolvedLinkLists,
    });
  }

  return Object.freeze({ probeTrackTopicsInTab });
}
