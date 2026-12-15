import type { ExternalValue } from "../lib/security/external-values.ts";

export async function runExcalidrawSvgExport(): Promise<
  | { readonly ok: true; readonly svg: string }
  | { readonly ok: false; readonly error: string }
> {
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

  const readSvgChunk = async (chunk: ExternalValue): Promise<string> => {
    const raw =
      chunk && typeof chunk === "object" && "data" in chunk
        ? (chunk as { readonly data: ExternalValue }).data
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
    const radios = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input[type="radio"][name="exportScale"]',
      ),
    );

    const matchRadio =
      radios.find((radio) => {
        const label =
          radio.closest("label")?.textContent ||
          radio.getAttribute("aria-label") ||
          radio.parentElement?.textContent ||
          radio.value ||
          "";

        return /\b1\s*[\u00d7x]\b/i.test(label.trim()) || radio.value === "1";
      }) || radios[0];

    if (matchRadio && !matchRadio.checked) {
      matchRadio.click();
    }
  };

  const ready = await waitUntil(
    () => findGuestButton() || findMenuTrigger(),
    15000,
  );

  if (!ready) {
    return { ok: false, error: "Excalidraw menu did not load." };
  }

  const guestButton = findGuestButton();

  if (guestButton) {
    guestButton.click();
    const menuReady = await waitUntil(findMenuTrigger, 15000);

    if (!menuReady) {
      return {
        ok: false,
        error: "Excalidraw menu did not appear after guest join.",
      };
    }
  }

  await sleep(600);

  const captured = { svg: "" };
  const capturedBlobs = new Map<string, Blob>();

  const recordSvg = (text: string): void => {
    if (text.includes("<svg") && text.includes("</svg>")) {
      captured.svg = text;
    }
  };

  const pickerWindow = globalThis as ExternalValue as {
    showSaveFilePicker?: (options?: ExternalValue) => Promise<ExternalValue>;
  };

  const hasPicker = typeof pickerWindow.showSaveFilePicker === "function";
  const origPicker = pickerWindow.showSaveFilePicker;
  const origCreateObjectUrl = URL.createObjectURL.bind(URL);
  const origAnchorClick = HTMLAnchorElement.prototype.click;

  pickerWindow.showSaveFilePicker = async () => {
    const chunks: string[] = [];

    return {
      name: "diagram.svg",
      createWritable: async () => ({
        write: async (chunk: ExternalValue) => {
          chunks.push(await readSvgChunk(chunk));
          recordSvg(chunks.join(""));
        },
        close: async () => {
          recordSvg(chunks.join(""));
        },
      }),
    };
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

  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement): void {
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
  };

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

    const exportSvgButton = await waitElement(
      'button[aria-label="Export to SVG"]',
      "Excalidraw SVG export button not found.",
    );

    selectOneXScale();
    exportSvgButton.click();

    const svg = await waitUntil(() => captured.svg || null, 15000);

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
