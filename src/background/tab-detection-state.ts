import { validatedDocumentsRecord } from "./document-validation.ts";
import { mergeDetectedStreams } from "../lib/media/stream-collection.ts";
import {
  externalRecord,
  type ExternalRecord,
} from "../lib/security/external-values.ts";
import { outlineKey, stateKey } from "./session-keys.ts";
import type {
  ProbedStream,
  StoredStreamRecord,
  SubtitleTrack,
  TabDetectionState,
} from "./types.ts";

/**
 * Reads saved stream records into the current shape. The `variants` property
 * was written by earlier releases for the same list of video quality choices.
 */
function currentStreamState(storedStreams: readonly unknown[]): ProbedStream[] {
  return storedStreams.map((storedStream) => {
    const stream = storedStream as StoredStreamRecord;
    const { variants: earlierQualityOptions, ...currentStream } = stream;

    return {
      ...currentStream,
      qualityOptions: stream.qualityOptions || earlierQualityOptions || [],
    };
  });
}

function rawStoredStreams(value: ExternalRecord | null): unknown[] {
  if (Array.isArray(value?.streams)) {
    return value.streams;
  }

  if (Array.isArray(value?.videos)) {
    return value.videos;
  }

  return [];
}

async function getState(tabId: number): Promise<TabDetectionState> {
  const stored = await chrome.storage.session.get(stateKey(tabId));
  const value = stored[stateKey(tabId)];

  if (Array.isArray(value)) {
    return {
      pageUrl: "",
      streams: currentStreamState(value),
      subtitles: [],
    };
  }

  const record = externalRecord(value);
  const documents = validatedDocumentsRecord(record?.documents);

  return {
    pageUrl: typeof record?.pageUrl === "string" ? record.pageUrl : "",
    streams: currentStreamState(rawStoredStreams(record)),
    subtitles: Array.isArray(record?.subtitles)
      ? (record.subtitles as SubtitleTrack[])
      : [],
    ...(documents ? { documents } : {}),
  };
}

async function setState(
  tabId: number,
  state: TabDetectionState,
): Promise<void> {
  await chrome.storage.session.set({ [stateKey(tabId)]: state });
  const streamCount = mergeDetectedStreams(state.streams).length;

  await chrome.action.setBadgeText({
    tabId,
    text: streamCount ? String(streamCount) : "",
  });

  if (streamCount > 0) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563eb" });
  }
}

export function createTabDetectionState() {
  const tabGenerations = new Map<number, number>();

  function currentTabGeneration(tabId: number): number {
    return tabGenerations.get(tabId) ?? 0;
  }

  async function resetPageState(
    tabId: number,
    pageUrl: string,
  ): Promise<TabDetectionState> {
    tabGenerations.set(tabId, currentTabGeneration(tabId) + 1);

    const freshState: TabDetectionState = {
      pageUrl,
      streams: [],
      subtitles: [],
    };

    await chrome.storage.session.remove(outlineKey(tabId));
    await setState(tabId, freshState);

    return freshState;
  }

  async function synchronizePageState(
    tabId: number,
    pageUrl: string,
  ): Promise<TabDetectionState> {
    const state = await getState(tabId);

    if (!pageUrl || state.pageUrl === pageUrl) {
      return state;
    }

    if (!state.pageUrl) {
      const boundState: TabDetectionState = { ...state, pageUrl };

      await setState(tabId, boundState);

      return boundState;
    }

    return resetPageState(tabId, pageUrl);
  }

  /** Clears page observations when a tab navigates into an extension-owned page. */
  async function clearExtensionPageState(
    tabId: number,
    pageUrl: string,
  ): Promise<void> {
    await resetPageState(tabId, pageUrl);
  }

  return Object.freeze({
    getState,
    synchronizePageState,
    resetPageState,
    clearExtensionPageState,
    currentTabGeneration,
    setState,
  });
}
