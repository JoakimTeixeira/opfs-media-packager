interface TrackExistingSyncState {
  trackExistingDownloads: Set<string> | null;
}

interface SyncTrackExistingDownloadsOptions {
  readonly appState: TrackExistingSyncState;
  readonly folderPath: readonly string[] | undefined;
  readonly settledRoots: Set<string>;
  readonly loadExistingDownloadsIndex: (
    folderPath?: readonly string[],
    options?: { readonly quick?: boolean },
  ) => Promise<Set<string>>;
}

/**
 * Keeps the existing-downloads index synchronized across multi-root Tracks
 * without stalling mid-track or discarding paths recorded during the run.
 */
export async function syncTrackExistingDownloadsForTopic({
  appState,
  folderPath,
  settledRoots,
  loadExistingDownloadsIndex,
}: SyncTrackExistingDownloadsOptions): Promise<void> {
  const rootKey = (folderPath?.[0] || "").trim().toLowerCase();

  if (settledRoots.has(rootKey) && appState.trackExistingDownloads !== null) {
    return;
  }

  settledRoots.add(rootKey);

  const fetched = await loadExistingDownloadsIndex(folderPath, {
    quick: true,
  });

  if (appState.trackExistingDownloads === null) {
    appState.trackExistingDownloads = fetched;

    return;
  }

  for (const path of fetched) {
    appState.trackExistingDownloads.add(path);
  }
}
