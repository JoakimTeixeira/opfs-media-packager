export function registerDownloadFilenameTargets(
  pendingDownloadTargets: Map<string, string>,
): void {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const filename =
      pendingDownloadTargets.get(item.url) ||
      (pendingDownloadTargets.size === 1
        ? [...pendingDownloadTargets.values()][0]
        : null);

    if (!filename) {
      suggest();

      return;
    }

    pendingDownloadTargets.delete(item.url);
    suggest({ filename, conflictAction: "uniquify" });
  });
}
