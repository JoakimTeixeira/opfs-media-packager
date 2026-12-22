import {
  buildExistingDownloadIndex,
  buildExistingDownloadMap,
  existingDownloadQueryTerms,
  findInProgressDownload as matchInProgressDownload,
  hasExistingDownload,
  normalizeDownloadPath,
  settleExistingDownloadMap,
} from "../lib/downloads/existing-downloads.ts";
import {
  downloadRelativePath,
  downloadSubfolderOrDefault,
} from "../lib/downloads/download-subfolder.ts";
import { createLocalDownloadFolderIndex } from "./local-download-folder.ts";

const DOWNLOAD_SEARCH_SETTLE_DELAY_MS = 150;
const QUICK_EXISTENCE_WAIT_MS = 250;
const EXISTENCE_EVICTION_DEBOUNCE_MS = 300;
const EXISTENCE_MAX_WAIT_MS = 2000;

function waitForDownloadExistenceUpdate(
  downloadIds: readonly number[],
  fallbackDelayMs: number,
): Promise<void> {
  const events = chrome.downloads?.onChanged;
  const watchedDownloadIds = new Set(downloadIds);

  if (
    !events?.addListener ||
    !events.removeListener ||
    !watchedDownloadIds.size
  ) {
    return new Promise((resolve) => setTimeout(resolve, fallbackDelayMs));
  }

  return new Promise((resolve) => {
    const state: {
      settled: boolean;
      debounceTimer: ReturnType<typeof setTimeout> | null;
      maxTimer: ReturnType<typeof setTimeout> | null;
    } = { settled: false, debounceTimer: null, maxTimer: null };

    const finish = (): void => {
      if (state.settled) {
        return;
      }

      state.settled = true;

      if (state.debounceTimer !== null) {
        clearTimeout(state.debounceTimer);
      }

      if (state.maxTimer !== null) {
        clearTimeout(state.maxTimer);
      }

      events.removeListener(listener);
      resolve();
    };

    const listener = (delta: chrome.downloads.DownloadDelta): void => {
      if (
        !watchedDownloadIds.has(delta.id) ||
        delta.exists?.current !== false
      ) {
        return;
      }

      if (state.debounceTimer !== null) {
        clearTimeout(state.debounceTimer);
      }

      state.debounceTimer = globalThis.setTimeout(
        finish,
        EXISTENCE_EVICTION_DEBOUNCE_MS,
      );
    };

    const maxWaitMs = Math.max(fallbackDelayMs * 2, EXISTENCE_MAX_WAIT_MS);

    state.debounceTimer = globalThis.setTimeout(finish, fallbackDelayMs);
    state.maxTimer = globalThis.setTimeout(finish, maxWaitMs);
    events.addListener(listener);
  });
}

import {
  filterEvictedPaths,
  mergePathsById,
  reconcileBackgroundRefresh,
  type ExistingDownloadIndexState,
} from "./existing-download-index-helpers.ts";

interface ExistingDownloadIndexDependencies {
  readonly appState: ExistingDownloadIndexState;
  readonly currentDownloadSubfolder: () => string;
  readonly setStatus: (message: string, details?: string) => void;
}

async function searchScopedCompletedDownloads(
  queryTerms: readonly string[],
): Promise<readonly chrome.downloads.DownloadItem[]> {
  if (!queryTerms.length) {
    return chrome.downloads.search({
      state: "complete",
      exists: true,
      limit: 0,
    });
  }

  try {
    return await chrome.downloads.search({
      state: "complete",
      exists: true,
      limit: 0,
      query: [...queryTerms],
    });
  } catch {
    return chrome.downloads.search({
      state: "complete",
      exists: true,
      limit: 0,
    });
  }
}

export function createExistingDownloadIndexService({
  appState,
  currentDownloadSubfolder,
  setStatus,
}: ExistingDownloadIndexDependencies) {
  const evictedPaths = new Set<string>();

  const localFolder = createLocalDownloadFolderIndex(appState);

  async function loadExistingDownloadsIndex(
    folderPath?: readonly string[],
    options?: { readonly quick?: boolean },
  ): Promise<Set<string>> {
    try {
      const queryTerms = existingDownloadQueryTerms(
        appState.downloadSubfolder,
        folderPath,
      );

      if (!options) {
        const initial = await searchScopedCompletedDownloads(queryTerms);

        if (!initial.length) {
          return new Set(await localFolder.refresh());
        }

        await new Promise<void>((resolve) =>
          setTimeout(resolve, DOWNLOAD_SEARCH_SETTLE_DELAY_MS),
        );

        return new Set([
          ...(await localFolder.refresh()),
          ...filterEvictedPaths(
            buildExistingDownloadIndex(
              await searchScopedCompletedDownloads(queryTerms),
            ),
            evictedPaths,
          ),
        ]);
      }

      if (!options.quick) {
        setStatus(
          "Checking existing downloads…",
          "Waiting for Chrome to confirm which saved files are still on disk.",
        );
      }

      const relevantFolder = downloadSubfolderOrDefault(
        [appState.downloadSubfolder, ...(folderPath ?? []).slice(0, 1)]
          .filter(Boolean)
          .join("/"),
      );

      const initialSettled = await settleExistingDownloadMap({
        search: () => searchScopedCompletedDownloads(queryTerms),
        waitForExistenceUpdate: waitForDownloadExistenceUpdate,
        relevantFolder,
        wait: (milliseconds) =>
          new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
        quick: options.quick,
      });

      const settled =
        options.quick && initialSettled.paths.size > 0
          ? await waitForDownloadExistenceUpdate(
              [...initialSettled.pathsById.keys()],
              QUICK_EXISTENCE_WAIT_MS,
            ).then(async () =>
              buildExistingDownloadMap(
                await searchScopedCompletedDownloads(queryTerms),
              ),
            )
          : initialSettled;

      mergePathsById(
        appState.trackExistingDownloadPathsById,
        settled.pathsById,
        evictedPaths,
      );

      return new Set([
        ...filterEvictedPaths(settled.paths, evictedPaths),
        ...(await localFolder.refresh()),
      ]);
    } catch {
      appState.trackExistingDownloadPathsById = new Map<number, string>();

      return new Set(localFolder.cachedPaths());
    }
  }

  function subscribeExistingDownloadEvictions(): () => void {
    const events = chrome.downloads?.onChanged;

    if (!events?.addListener || !events?.removeListener) {
      return () => {};
    }

    const listener = (delta: chrome.downloads.DownloadDelta): void => {
      const disappeared = delta.exists?.current === false;

      const invalidated =
        Boolean(delta.state?.current) && delta.state?.current !== "complete";

      if (!disappeared && !invalidated) {
        return;
      }

      const stalePath = appState.trackExistingDownloadPathsById.get(delta.id);

      if (!stalePath) {
        return;
      }

      evictedPaths.add(stalePath);
      appState.trackExistingDownloads?.delete(stalePath);
      appState.trackExistingDownloadPathsById.delete(delta.id);
    };

    events.addListener(listener);

    return () => events.removeListener(listener);
  }

  function isAlreadyDownloadedFile(
    outputName: string,
    folder = currentDownloadSubfolder(),
  ): boolean {
    if (!appState.trackExistingDownloads?.size) {
      return false;
    }

    const relativeTarget = downloadRelativePath(folder, outputName);

    return hasExistingDownload(appState.trackExistingDownloads, relativeTarget);
  }

  function recordDownloadedRelativePath(relativePath: string): void {
    const normalized = normalizeDownloadPath(relativePath);

    if (!normalized) {
      return;
    }

    evictedPaths.delete(normalized);
    appState.trackExistingDownloads?.add(normalized);
  }

  function refreshExistingDownloadsInBackground(
    folderPath?: readonly string[],
  ): { readonly promise: Promise<number>; readonly cancel: () => void } {
    const refreshState = { cancelled: false };

    const initialPaths = new Set([
      ...appState.trackExistingDownloadPathsById.values(),
      ...(appState.trackExistingDownloads ?? []),
    ]);

    const queryTerms = existingDownloadQueryTerms(
      appState.downloadSubfolder,
      folderPath,
    );

    const relevantFolder = downloadSubfolderOrDefault(
      [appState.downloadSubfolder, ...(folderPath ?? []).slice(0, 1)]
        .filter(Boolean)
        .join("/"),
    );

    const promise = settleExistingDownloadMap({
      search: () => searchScopedCompletedDownloads(queryTerms),
      waitForExistenceUpdate: waitForDownloadExistenceUpdate,
      relevantFolder,
      wait: (milliseconds) =>
        new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
      quick: false,
    })
      .then((settled) =>
        refreshState.cancelled
          ? 0
          : reconcileBackgroundRefresh(
              appState,
              initialPaths,
              {
                ...settled,
                paths: new Set([
                  ...settled.paths,
                  ...localFolder.cachedPaths(),
                ]),
              },
              evictedPaths,
            ),
      )
      .catch(() => 0);

    return {
      promise,
      cancel: () => {
        refreshState.cancelled = true;
      },
    };
  }

  async function findInProgressDownload(
    outputName: string,
    folder = currentDownloadSubfolder(),
  ): Promise<{ readonly id: number; readonly filename: string } | null> {
    try {
      const items = await chrome.downloads.search({
        state: "in_progress",
        limit: 0,
      });

      const relativeTarget = downloadRelativePath(folder, outputName);
      const matched = matchInProgressDownload(items, relativeTarget);

      if (typeof matched?.id !== "number" || !matched.filename) {
        return null;
      }

      return { id: matched.id, filename: matched.filename };
    } catch {
      return null;
    }
  }

  return Object.freeze({
    selectLocalDownloadFolder: localFolder.select,
    loadExistingDownloadsIndex,
    refreshExistingDownloadsInBackground,
    findInProgressDownload,
    subscribeExistingDownloadEvictions,
    isAlreadyDownloadedFile,
    recordDownloadedRelativePath,
  });
}
