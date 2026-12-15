import type { TrackScan, WorkerTabProbe } from "./types.ts";
import { recoverPdfSlideLinks } from "../lib/materials/topic-pdf-recovery.ts";

const scanWriteQueues = new Map<string, Promise<TrackScan | null>>();
const trackScanKey = (scanId: string): string => `track-scan:${scanId}`;
const probeKey = (tabId: number): string => `track-probe:${tabId}`;

export function createTrackScanStore() {
  async function getTrackScan(scanId: string): Promise<TrackScan | null> {
    const stored = await chrome.storage.session.get(trackScanKey(scanId));
    const scan = stored[trackScanKey(scanId)] as TrackScan | undefined;

    if (!scan) {
      return null;
    }

    return {
      ...scan,
      discovered: scan.discovered.map((topic) =>
        topic.documents
          ? { ...topic, documents: recoverPdfSlideLinks(topic.documents) }
          : topic,
      ),
    };
  }

  async function setTrackScan(scan: TrackScan): Promise<void> {
    await chrome.storage.session.set({ [trackScanKey(scan.id)]: scan });
  }

  async function getTabProbe(tabId: number): Promise<WorkerTabProbe | null> {
    const stored = await chrome.storage.session.get(probeKey(tabId));

    return (stored[probeKey(tabId)] as WorkerTabProbe | undefined) || null;
  }

  /**
   * Serializes updates for one Track scan so parallel topic probes preserve
   * every discovered Topic in session storage.
   */
  function updateTrackScan(
    scanId: string,
    transform: (scan: TrackScan) => TrackScan | null,
  ): Promise<TrackScan | null> {
    const previous =
      scanWriteQueues.get(scanId) || Promise.resolve<TrackScan | null>(null);

    const next = previous
      .catch(() => null)
      .then(async (): Promise<TrackScan | null> => {
        const scan = await getTrackScan(scanId);

        if (!scan) {
          return null;
        }

        const updated = transform(scan);

        if (!updated) {
          return scan;
        }

        await setTrackScan(updated);

        return updated;
      });

    scanWriteQueues.set(scanId, next);

    return next;
  }

  function incrementCheckedTopicCount(
    scanId: string,
  ): Promise<TrackScan | null> {
    return updateTrackScan(scanId, (current) =>
      Object.freeze({
        ...current,
        nextTopicIndex: Math.min(
          current.topics.length,
          current.nextTopicIndex + 1,
        ),
      }),
    );
  }

  function markTrackScanReady(
    scanId: string,
    rateLimited = false,
  ): Promise<TrackScan | null> {
    return updateTrackScan(scanId, (current) =>
      Object.freeze({
        ...current,
        status: "ready" as const,
        rateLimited: Boolean(rateLimited),
        nextTopicIndex: current.topics.length,
        currentTopicIndex: null,
      }),
    );
  }

  return Object.freeze({
    getTrackScan,
    setTrackScan,
    getTabProbe,
    updateTrackScan,
    incrementCheckedTopicCount,
    markTrackScanReady,
  });
}
