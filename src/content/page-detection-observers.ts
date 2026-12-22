export function installPageDetectionObservers(
  reportPageLocation: (force?: boolean) => boolean,
  runDetections: (force?: boolean) => void,
): void {
  const syncPageDetections = (): void => {
    if (!reportPageLocation()) {
      runDetections();
    }
  };

  syncPageDetections();

  document.addEventListener("DOMContentLoaded", () => runDetections(true), {
    once: true,
  });

  globalThis.addEventListener("load", () => runDetections(true), {
    once: true,
  });

  globalThis.addEventListener("popstate", syncPageDetections);
  globalThis.addEventListener("hashchange", syncPageDetections);

  globalThis.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      reportPageLocation(true);
    }
  });

  new MutationObserver(syncPageDetections).observe(
    document.documentElement || document,
    {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srclang", "lang", "label"],
    },
  );
}
