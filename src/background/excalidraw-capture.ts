type ExcalidrawExportResult =
  | { readonly ok: true; readonly svg: string }
  | { readonly ok: false; readonly error: string };

export async function runExcalidrawSvgExport(): Promise<ExcalidrawExportResult> {
  const LOAD_TIMEOUT_MS = 15_000;
  const EXPORT_TIMEOUT_MS = 15_000;
  const MENU_SETTLE_DELAY_MS = 600;

  const sleep = (durationMs: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, durationMs));

  const waitUntil = async <T>(
    probe: () => T | null | undefined,
    timeoutMs: number,
  ): Promise<T | null> => {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const found = probe();

      if (found !== null && found !== undefined) {
        return found;
      }

      await sleep(100);
    }

    return null;
  };

  const waitElement = async (
    selector: string,
    missingError: string,
  ): Promise<HTMLElement> => {
    const element = await waitUntil(
      () => document.querySelector<HTMLElement>(selector),
      10000,
    );

    if (!element) {
      throw new Error(missingError);
    }

    return element;
  };

  const findGuestButton = (): HTMLButtonElement | null =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        'button[type="submit"], button',
      ),
    ).find((button) => /join as a guest/i.test(button.textContent || "")) ||
    null;

  const findMenuTrigger = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-testid="main-menu-trigger"]');

  const readSvgChunk = async (chunk: unknown): Promise<string> => {
    const raw =
      chunk && typeof chunk === "object" && "data" in chunk
        ? (chunk as { readonly data: unknown }).data
        : chunk;

    if (raw instanceof Blob) {
      return raw.text();
    }

    if (typeof raw === "string") {
      return raw;
    }

    return new TextDecoder().decode(raw as BufferSource);
  };

  const selectOneXScale = (): void => {
    const radio =
      document.querySelector<HTMLInputElement>(
        'input[type="radio"][name="exportScale"][value="1"]',
      ) ||
      document.querySelector<HTMLInputElement>(
        'input[type="radio"][name="exportScale"]',
      );

    if (radio && !radio.checked) {
      radio.click();
    }
  };

  const ready = await waitUntil(
    () => findGuestButton() || findMenuTrigger(),
    LOAD_TIMEOUT_MS,
  );

  if (!ready) {
    return { ok: false, error: "Excalidraw menu did not load." };
  }

  const guestButton = findGuestButton();

  if (guestButton) {
    guestButton.click();

    const menuReady = await waitUntil(findMenuTrigger, LOAD_TIMEOUT_MS);

    if (!menuReady) {
      return {
        ok: false,
        error: "Excalidraw menu did not appear after guest join.",
      };
    }
  }

  await sleep(MENU_SETTLE_DELAY_MS);

  const captured = { svg: "" };
  const capturedBlobs = new Map<string, Blob>();

  const recordSvg = (text: string): void => {
    if (text.includes("<svg") && text.includes("</svg>")) {
      captured.svg = text;
    }
  };

  const pickerWindow = globalThis as unknown as {
    showSaveFilePicker?: (options?: unknown) => Promise<unknown>;
  };

  const hasPicker = typeof pickerWindow.showSaveFilePicker === "function";
  const origPicker = pickerWindow.showSaveFilePicker;
  const origCreateObjectUrl = URL.createObjectURL.bind(URL);
  const origAnchorClick = HTMLAnchorElement.prototype.click;

  pickerWindow.showSaveFilePicker = () => {
    const chunks: string[] = [];

    return Promise.resolve({
      name: "diagram.svg",
      createWritable: () =>
        Promise.resolve({
          write: async (chunk: unknown) => {
            chunks.push(await readSvgChunk(chunk));
            recordSvg(chunks.join(""));
          },
          close: () => {
            recordSvg(chunks.join(""));

            return Promise.resolve();
          },
        }),
    });
  };

  URL.createObjectURL = (blobOrMediaSource: Blob | MediaSource): string => {
    const url = origCreateObjectUrl(blobOrMediaSource);

    if (blobOrMediaSource instanceof Blob) {
      capturedBlobs.set(url, blobOrMediaSource);

      blobOrMediaSource
        .text()
        .then(recordSvg)
        .catch(() => {});
    }

    return url;
  };

  class CapturedDownloadAnchor extends HTMLAnchorElement {
    override click(): void {
      const blob = capturedBlobs.get(this.href);

      if (
        blob &&
        (blob.type.includes("svg") || /\.svg$/i.test(this.download || ""))
      ) {
        blob
          .text()
          .then(recordSvg)
          .catch(() => {});

        return;
      }

      origAnchorClick.call(this);
    }
  }

  HTMLAnchorElement.prototype.click = CapturedDownloadAnchor.prototype.click;

  try {
    const menuTrigger = await waitElement(
      '[data-testid="main-menu-trigger"]',
      "Excalidraw main menu not found.",
    );

    menuTrigger.click();

    const exportButton = await waitElement(
      '[data-testid="image-export-button"]',
      "Excalidraw export button not found.",
    );

    exportButton.click();

    const format = await waitUntil(
      () =>
        document.querySelector<HTMLElement>(
          'button[aria-label="Export to SVG"]',
        ) ||
        document.querySelector<HTMLElement>(
          'input[name="exportFileType"][aria-label="SVG"]',
        ),
      10000,
    );

    if (format instanceof HTMLInputElement && !format.checked) {
      format.click();
    }

    const exportSvgButton = await waitElement(
      'button[aria-label="Export to SVG"]',
      "Excalidraw SVG export button not found.",
    );

    selectOneXScale();
    exportSvgButton.click();

    const svg = await waitUntil(() => captured.svg || null, EXPORT_TIMEOUT_MS);

    return svg
      ? { ok: true, svg }
      : { ok: false, error: "Timed out waiting for Excalidraw SVG export." };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not export Excalidraw SVG.",
    };
  } finally {
    if (hasPicker) {
      pickerWindow.showSaveFilePicker = origPicker;
    }

    if (!hasPicker) {
      delete pickerWindow.showSaveFilePicker;
    }

    URL.createObjectURL = origCreateObjectUrl;
    HTMLAnchorElement.prototype.click = origAnchorClick;
  }
}
