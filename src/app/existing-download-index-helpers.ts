export interface ExistingDownloadIndexState {
  downloadSubfolder: string;
  trackExistingDownloads: Set<string> | null;
  trackExistingDownloadPathsById: Map<number, string>;
}

export function mergePathsById(
  target: Map<number, string>,
  pathsById: ReadonlyMap<number, string>,
  evictedPaths: ReadonlySet<string>,
): void {
  for (const [id, path] of pathsById) {
    if (evictedPaths.has(path)) {
      target.delete(id);
      continue;
    }

    target.set(id, path);
  }
}

export function filterEvictedPaths(
  paths: ReadonlySet<string>,
  evictedPaths: ReadonlySet<string>,
): Set<string> {
  const usable = new Set<string>();

  for (const path of paths) {
    if (!evictedPaths.has(path)) {
      usable.add(path);
    }
  }

  return usable;
}

export function reconcileBackgroundRefresh(
  appState: ExistingDownloadIndexState,
  initialPaths: ReadonlySet<string>,
  settled: {
    readonly paths: ReadonlySet<string>;
    readonly pathsById: ReadonlyMap<number, string>;
  },
  evictedPaths: ReadonlySet<string>,
): number {
  if (appState.trackExistingDownloads === null) {
    return 0;
  }

  const evicted = { count: 0 };

  for (const previousPath of initialPaths) {
    if (!settled.paths.has(previousPath) || evictedPaths.has(previousPath)) {
      appState.trackExistingDownloads.delete(previousPath);
      evicted.count += 1;
    }
  }

  for (const currentPath of settled.paths) {
    if (!evictedPaths.has(currentPath)) {
      appState.trackExistingDownloads.add(currentPath);
    }
  }

  for (const [id, path] of appState.trackExistingDownloadPathsById) {
    if (!settled.paths.has(path) || evictedPaths.has(path)) {
      appState.trackExistingDownloadPathsById.delete(id);
    }
  }

  mergePathsById(
    appState.trackExistingDownloadPathsById,
    settled.pathsById,
    evictedPaths,
  );

  return evicted.count;
}
