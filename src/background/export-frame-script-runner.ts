export async function runExportFrameScriptInFrame<T>(
  tabId: number,
  frameId: number,
  func: () => Promise<T>,
  helperFiles: readonly string[],
): Promise<chrome.scripting.InjectionResult<T>[]> {
  const target = { tabId, frameIds: [frameId] };

  if (helperFiles.length > 0) {
    await chrome.scripting.executeScript({
      target,
      world: "MAIN",
      files: [...helperFiles],
    });
  }

  return chrome.scripting.executeScript({
    target,
    world: "MAIN",
    func,
  });
}
