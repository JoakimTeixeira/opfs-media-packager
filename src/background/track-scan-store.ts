import type { TrackScan, WorkerTabProbe } from "./types.ts";
import { recoverPdfSlideLinks } from "../lib/materials/topic-pdf-recovery.ts";

const scanWriteQueues = new Map<string, Promise<TrackScan | null>>();
const trackScanKey = (scanId: string): string => `track-scan:${scanId}`;
const probeKey = (tabId: number): string => `track-probe:${tabId}`;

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

async function removeTrackScan(scanId: string): Promise<void> {
  await chrome.storage.session.remove(trackScanKey(scanId));
}

async function getTabProbe(tabId: number): Promise<WorkerTabProbe | null> {
  const stored = await chrome.storage.session.get(probeKey(tabId));

  return (stored[probeKey(tabId)] as WorkerTabProbe | undefined) || null;
}

export function createTrackScanStore() {
  /**
   * Serializes updates for one Track scan so parallel topic probes preserve
   * every discovered Topic in session storage.
   */
  function updateTrackScan(
    scanId: string,
    transform: (scan: TrackScan) => TrackScan | null,
  ): Promise<TrackScan | null> {
    const previousWrite =
      scanWriteQueues.get(scanId) || Promise.resolve<TrackScan | null>(null);

    const nextWrite = previousWrite
      .catch(() => null)
      .then(async (): Promise<TrackScan | null> => {
        const scan = await getTrackScan(scanId);

        if (!scan) {
          return null;
        }

        const updatedScan = transform(scan);

        if (!updatedScan) {
          return scan;
        }

        await setTrackScan(updatedScan);

        return updatedScan;
      });

    scanWriteQueues.set(scanId, nextWrite);

    return nextWrite;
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
    removeTrackScan,
    getTabProbe,
    updateTrackScan,
    incrementCheckedTopicCount,
    markTrackScanReady,
  });
}
