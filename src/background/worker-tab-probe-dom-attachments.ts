import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { WorkerTabProbeDependencies } from "./worker-tab-probe-types.ts";
import type { TrackScan, WorkerTabProbe, SubtitleCandidate } from "./types.ts";

type WorkerDomAttachmentServices = Pick<
  WorkerTabProbeDependencies,
  | "resolveExtraSubtitle"
  | "storeProbeSubtitles"
  | "extractFrameDocuments"
  | "storeDiscoveredTopic"
  | "documentsOnlyStream"
  | "isPresent"
>;

export async function attachWorkerDomSubtitles(
  tabId: number,
  probe: WorkerTabProbe,
  scan: TrackScan,
  services: WorkerDomAttachmentServices,
): Promise<void> {
  if (!probe.streamCaptured || probe.hasSubtitles) {
    return;
  }

  const domSubtitles = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "collect-page-subtitles" })
      .catch(() => null),
  );

  if (!Array.isArray(domSubtitles?.tracks) || !domSubtitles.tracks.length) {
    return;
  }

  const topicText = scan.topics[probe.topicIndex]?.fileTitle || "";
  const tab = await chrome.tabs.get(tabId).catch(() => null);

  const candidates = await Promise.all(
    (domSubtitles.tracks as SubtitleCandidate[]).map((track) =>
      services.resolveExtraSubtitle(track, tab?.url || "", topicText, tabId),
    ),
  );

  const resolvedTracks = candidates.filter(services.isPresent);

  if (resolvedTracks.length) {
    await services.storeProbeSubtitles(tabId, resolvedTracks);
  }
}

export async function attachWorkerDomDocuments(
  tabId: number,
  probe: WorkerTabProbe,
  scan: TrackScan,
  services: WorkerDomAttachmentServices,
): Promise<void> {
  const existing = scan.discovered.find(
    (item) => item.topicIndex === probe.topicIndex,
  );

  if (existing?.documents) {
    return;
  }

  const domDocuments = await services.extractFrameDocuments(tabId);

  if (!domDocuments) {
    return;
  }

  if (existing) {
    await services.storeDiscoveredTopic(
      probe.scanId,
      probe.topicIndex,
      { ...existing, documents: domDocuments },
      { rejectDuplicateFromOtherTopic: true },
    );

    return;
  }

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const topicUrl = scan.topics[probe.topicIndex]?.url || "";

  await services.storeDiscoveredTopic(
    probe.scanId,
    probe.topicIndex,
    services.documentsOnlyStream(
      probe.topicIndex,
      safeMediaUrl(tab?.url) || topicUrl,
      domDocuments,
    ),
    { rejectDuplicateFromOtherTopic: true },
  );
}
