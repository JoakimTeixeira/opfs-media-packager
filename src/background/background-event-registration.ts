import type { createManifestRecordingService } from "./manifest-recording.ts";
import type { createSubtitleRecordingService } from "./subtitle-recording.ts";
import { registerBrowserLifecycle } from "./browser-lifecycle.ts";

type BackgroundEventDependencies = {
  recordManifest: ReturnType<
    typeof createManifestRecordingService
  >["recordManifest"];
  recordSubtitle: ReturnType<
    typeof createSubtitleRecordingService
  >["recordSubtitle"];
  lifecycle: Parameters<typeof registerBrowserLifecycle>[0];
};

export function registerBackgroundEvents({
  recordManifest,
  recordSubtitle,
  lifecycle,
}: BackgroundEventDependencies) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      recordManifest(details).catch(() => {});
    },
    { urls: ["<all_urls>"] },
  );

  chrome.webRequest.onCompleted.addListener(
    (details) => {
      recordSubtitle(details).catch(() => {});
    },
    { urls: ["<all_urls>"] },
  );

  registerBrowserLifecycle(lifecycle);
}
