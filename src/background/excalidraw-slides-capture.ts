type ExcalidrawSlidesExportResult =
  | { readonly ok: true; readonly pptxBase64: string }
  | { readonly ok: false; readonly error: string };

export async function runExcalidrawSlidesPptxExport(): Promise<ExcalidrawSlidesExportResult> {
  const LOAD_TIMEOUT_MS = 20_000;
  const DIALOG_TIMEOUT_MS = 10_000;
  const EXPORT_TIMEOUT_MS = 30_000;
  const POLL_INTERVAL_MS = 100;
  const BASE64_CHUNK_BYTES = 0x8000;
  const ZIP_MAGIC_P = 0x50;
  const ZIP_MAGIC_K = 0x4b;

  const delay = (delayMs: number): Promise<void> =>
    new Promise((resolve) => {
      globalThis.setTimeout(resolve, delayMs);
    });

  const pollForValue = async <Value>(
    probe: () => Value | null | undefined,
    timeoutMs: number,
  ): Promise<Value | null> => {
    const deadline = Date.now() + timeoutMs;

    const next = async (): Promise<Value | null> => {
      const match = probe();

      if (match !== null && match !== undefined) {
        return match;
      }

      if (Date.now() >= deadline) {
        return null;
      }

      await delay(POLL_INTERVAL_MS);

      return next();
    };

    return next();
  };

  const toBase64 = (bytes: Uint8Array): string => {
    const parts: string[] = [];
    const cursor = { offset: 0 };

    while (cursor.offset < bytes.length) {
      const slice = bytes.subarray(
        cursor.offset,
        cursor.offset + BASE64_CHUNK_BYTES,
      );

      parts.push(String.fromCodePoint(...slice));
      cursor.offset += BASE64_CHUNK_BYTES;
    }

    return btoa(parts.join(""));
  };

  const isZipBytes = (bytes: Uint8Array): boolean =>
    bytes.length >= 2 && bytes[0] === ZIP_MAGIC_P && bytes[1] === ZIP_MAGIC_K;

  const findDownloadTrigger = (): HTMLButtonElement | null => {
    const toolbar = document.getElementById("presentation-toolbar");

    if (!toolbar) {
      return null;
    }

    const dialogButtons = Array.from(
      toolbar.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]',
      ),
    );

    return (
      dialogButtons.find((button) => Boolean(button.querySelector("svg"))) ??
      null
    );
  };

  const findPptxButton = (): HTMLButtonElement | null =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((button) => /save as pptx/i.test(button.textContent || "")) ?? null;

  const triggerButton = await pollForValue(
    findDownloadTrigger,
    LOAD_TIMEOUT_MS,
  );

  if (!triggerButton) {
    return {
      ok: false,
      error: "Excalidraw presentation toolbar did not load.",
    };
  }

  const captured = { pptxBase64: "" };
  const blobRegistry = new Map<string, Blob>();

  const recordBytes = (bytes: Uint8Array): void => {
    if (isZipBytes(bytes)) {
      captured.pptxBase64 = toBase64(bytes);
    }
  };

  const recordBlob = (blob: Blob): void => {
    blob
      .arrayBuffer()
      .then((buffer) => recordBytes(new Uint8Array(buffer)))
      .catch(() => {});
  };

  const restoreObjectUrl = URL.createObjectURL.bind(URL);
  const restoreAnchorClick = HTMLAnchorElement.prototype.click;

  const isPptxMime = (mimeType: string): boolean =>
    /presentationml|officedocument|zip|octet-stream/i.test(mimeType);

  URL.createObjectURL = (resource: Blob | MediaSource): string => {
    const objectUrl = restoreObjectUrl(resource);

    if (resource instanceof Blob) {
      blobRegistry.set(objectUrl, resource);

      if (isPptxMime(resource.type)) {
        recordBlob(resource);
      }
    }

    return objectUrl;
  };

  class PptxDownloadAnchor extends HTMLAnchorElement {
    override click(): void {
      const targetBlob = blobRegistry.get(this.href);

      if (
        targetBlob &&
        (/\.pptx$/i.test(this.download || "") || isPptxMime(targetBlob.type))
      ) {
        recordBlob(targetBlob);

        return;
      }

      restoreAnchorClick.call(this);
    }
  }

  HTMLAnchorElement.prototype.click = PptxDownloadAnchor.prototype.click;

  try {
    const toolbar = document.getElementById("presentation-toolbar");

    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    toolbar?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    triggerButton.click();

    const pptxButton = await pollForValue(findPptxButton, DIALOG_TIMEOUT_MS);

    if (!pptxButton) {
      return {
        ok: false,
        error: "Excalidraw Save as PPTX button not found.",
      };
    }

    pptxButton.click();

    const pptxBase64 = await pollForValue(
      () => captured.pptxBase64 || null,
      EXPORT_TIMEOUT_MS,
    );

    return pptxBase64
      ? { ok: true, pptxBase64 }
      : {
          ok: false,
          error: "Timed out waiting for Excalidraw PPTX export.",
        };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not export Excalidraw slides as PPTX.",
    };
  } finally {
    URL.createObjectURL = restoreObjectUrl;
    HTMLAnchorElement.prototype.click = restoreAnchorClick;
  }
}
