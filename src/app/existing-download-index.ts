import {
  buildExistingDownloadIndex,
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

const DOWNLOAD_SEARCH_SETTLE_DELAY_MS = 150;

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
      timeout: ReturnType<typeof setTimeout> | null;
    } = { settled: false, timeout: null };

    const finish = (): void => {
      if (state.settled) {
        return;
      }

      state.settled = true;

      if (state.timeout !== null) {
        clearTimeout(state.timeout);
      }

      events.removeListener(listener);
      resolve();
    };

    const listener = (delta: chrome.downloads.DownloadDelta): void => {
      if (watchedDownloadIds.has(delta.id) && delta.exists?.current === false) {
        finish();
      }
    };

    state.timeout = globalThis.setTimeout(finish, fallbackDelayMs);
    events.addListener(listener);
  });
}

interface ExistingDownloadIndexState {
  downloadSubfolder: string;
  trackExistingDownloads: Set<string> | null;
  trackExistingDownloadPathsById: Map<number, string>;
}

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
          return new Set<string>();
        }

        await new Promise<void>((resolve) =>
          setTimeout(resolve, DOWNLOAD_SEARCH_SETTLE_DELAY_MS),
        );

        return buildExistingDownloadIndex(
          await searchScopedCompletedDownloads(queryTerms),
        );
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

      const settled = await settleExistingDownloadMap({
        search: () => searchScopedCompletedDownloads(queryTerms),
        waitForExistenceUpdate: waitForDownloadExistenceUpdate,
        relevantFolder,
        wait: (milliseconds) =>
          new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
        quick: options.quick,
      });

      appState.trackExistingDownloadPathsById = settled.pathsById;

      return settled.paths;
    } catch {
      appState.trackExistingDownloadPathsById = new Map<number, string>();

      return new Set<string>();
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

    appState.trackExistingDownloads?.add(normalized);
  }

  function refreshExistingDownloadsInBackground(
    folderPath?: readonly string[],
  ): { readonly promise: Promise<number>; readonly cancel: () => void } {
    const refreshState = { cancelled: false };

    const initialPaths = new Set(
      appState.trackExistingDownloadPathsById.values(),
    );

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
      .then((settled) => {
        if (
          refreshState.cancelled ||
          appState.trackExistingDownloads === null
        ) {
          return 0;
        }

        const evicted = { count: 0 };

        for (const previousPath of initialPaths) {
          if (!settled.paths.has(previousPath)) {
            appState.trackExistingDownloads.delete(previousPath);
            evicted.count += 1;
          }
        }

        for (const currentPath of settled.paths) {
          appState.trackExistingDownloads.add(currentPath);
        }

        appState.trackExistingDownloadPathsById = settled.pathsById;

        return evicted.count;
      })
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
    loadExistingDownloadsIndex,
    refreshExistingDownloadsInBackground,
    findInProgressDownload,
    subscribeExistingDownloadEvictions,
    isAlreadyDownloadedFile,
    recordDownloadedRelativePath,
  });
}
