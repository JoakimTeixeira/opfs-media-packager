export async function waitForExcalidrawDrawing(): Promise<boolean> {
  if (!location.hash.startsWith("#json=")) {
    return true;
  }

  const SCENE_LOAD_TIMEOUT_MS = 60_000;
  const SCENE_STABLE_MS = 1_500;
  const POLL_INTERVAL_MS = 100;
  const PIXEL_ALPHA_INDEX = 3;
  const PIXEL_CHANNEL_COUNT = 4;
  const HASH_MULTIPLIER = 31;

  const waitUntil = async <T>(
    probe: () => T | null,
    timeoutMs: number,
  ): Promise<T | null> => {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const result = probe();

      if (result !== null) {
        return result;
      }

      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    return null;
  };

  const sample = document.createElement("canvas");

  sample.width = 160;
  sample.height = 100;
  const context = sample.getContext("2d", { willReadFrequently: true });

  if (!context) {
    return false;
  }

  const state = { signature: "", stableSince: 0 };

  const drawingReady = await waitUntil(() => {
    const sceneLoaded = performance
      .getEntriesByType("resource")
      .some((entry) => {
        const address = new URL(entry.name);

        return (
          address.origin === "https://json.excalidraw.com" &&
          address.pathname.startsWith("/api/v2/") &&
          (entry as PerformanceResourceTiming).responseEnd > 0
        );
      });

    const canvas = document.querySelector<HTMLCanvasElement>(
      "canvas.excalidraw__canvas.static",
    );

    if (!sceneLoaded || !canvas?.width || !canvas.height) {
      state.signature = "";

      return null;
    }

    if (document.fonts?.status === "loading") {
      state.signature = "";

      return null;
    }

    try {
      context.clearRect(0, 0, sample.width, sample.height);
      context.drawImage(canvas, 0, 0, sample.width, sample.height);

      const pixels = context.getImageData(
        0,
        0,
        sample.width,
        sample.height,
      ).data;

      const painted = pixels.some(
        (value, index) =>
          index % PIXEL_CHANNEL_COUNT === PIXEL_ALPHA_INDEX && value > 0,
      );

      const signature = pixels.reduce(
        (hash, value) => Math.imul(hash, HASH_MULTIPLIER) + value,
        0,
      );

      if (!painted) {
        state.signature = "";

        return null;
      }

      const current = String(signature);

      if (state.signature !== current) {
        state.signature = current;
        state.stableSince = Date.now();
      }

      return Date.now() - state.stableSince >= SCENE_STABLE_MS ? true : null;
    } catch {
      state.signature = "";

      return null;
    }
  }, SCENE_LOAD_TIMEOUT_MS);

  return drawingReady === true;
}
