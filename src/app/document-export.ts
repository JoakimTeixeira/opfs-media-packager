import type {
  ExportDiagramResponse,
  ExportSlidesResponse,
} from "./document-types.ts";
import {
  isExcalidrawSlidesUrl,
  prefixedDocumentFilename,
  type TopicCompanionDocuments,
  type TopicFileAsset,
  type TopicLinkAsset,
} from "../lib/materials/topic-assets.ts";
import {
  COMMON_IMAGE_EXTENSIONS,
  findExistingFilenameByExtensions,
} from "../lib/downloads/existing-downloads.ts";
import { inferGenericFileExtension } from "./document-format.ts";
import { formatTopicAssetStem } from "../lib/materials/extra-material.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { bytesFromBase64 } from "../background-media.ts";
import { peekUniqueDocumentFilename } from "./document-batch-state.ts";
import { exportExcalidrawSlidesPptx } from "./excalidraw-slides-export.ts";
import {
  exportSharedExcalidrawSvg,
  isSharedExcalidrawSceneUrl,
} from "./excalidraw-scene-export.ts";
import {
  excalidrawJsonShare,
  exportExcalidrawJsonSvg,
} from "./excalidraw-json-scene.ts";
import {
  awaitExportWithSignal,
  withExportDeadline,
} from "./export-deadline.ts";

const HIDDEN_FRAME_LOAD_TIMEOUT_MS = 15_000;

interface DocumentExportDependencies {
  readonly currentDownloadSubfolder: () => string;
  readonly existingDownloads: () => ReadonlySet<string> | null;
  readonly isAlreadyDownloadedFile: (
    filename: string,
    folder?: string,
  ) => boolean;
}

function slidesStartUrl(safeUrl: string): string {
  const parsed = new URL(safeUrl);
  const slideParam = parsed.searchParams.get("slide");

  if (slideParam !== null && /^\d+$/.test(slideParam)) {
    parsed.searchParams.delete("slide");
  }

  if (isExcalidrawSlidesUrl(safeUrl)) {
    parsed.searchParams.delete("startFrame");
  }

  return parsed.href;
}

async function waitForHiddenFrameLoad(
  frame: HTMLIFrameElement,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    throw new DOMException("Download cancelled", "AbortError");
  }

  await new Promise<void>((resolve, reject) => {
    const state = { done: false };

    const cleanup = (): void => {
      clearTimeout(timer);
      frame.removeEventListener("load", onLoad);
      signal.removeEventListener("abort", onAbort);
    };

    const finishResolve = (): void => {
      if (state.done) {
        return;
      }

      state.done = true;
      cleanup();
      resolve();
    };

    const onLoad = (): void => finishResolve();

    const onAbort = (): void => {
      if (state.done) {
        return;
      }

      state.done = true;
      cleanup();
      reject(new DOMException("Download cancelled", "AbortError"));
    };

    const timer = setTimeout(() => {
      state.done = true;
      cleanup();
      reject(new Error("Export frame did not load in time."));
    }, HIDDEN_FRAME_LOAD_TIMEOUT_MS);

    frame.addEventListener("load", onLoad, { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function resolvedBatchAssetName(
  topicTitle: string,
  rawName: string,
  extension: string,
  fallbackStem: string,
  sourceUrl?: string,
  ordinalBySource?: ReadonlyMap<string, number>,
): string {
  const formatted = formatTopicAssetStem({
    topicTitle,
    rawName: rawName || fallbackStem,
    sourceUrl,
    ordinalBySource,
  });

  return prefixedDocumentFilename(
    formatted.prefixTitle,
    formatted.rawName,
    extension,
    fallbackStem,
  );
}

function collectDocumentSourceUrls(
  documents: TopicCompanionDocuments | undefined,
): readonly (string | undefined)[] {
  if (!documents) {
    return [];
  }

  return [
    ...documents.pdfs.map((asset) => asset.sourceUrl),
    ...(documents.files ?? []).map((asset) => asset.sourceUrl),
    ...documents.images.map((asset) => asset.sourceUrl),
    ...documents.diagrams.map((asset) => asset.sourceUrl),
    ...documents.slides.map((asset) => asset.sourceUrl),
  ];
}

async function exportViaHiddenFrame<Value>(options: {
  readonly url: string;
  readonly framePrefix: string;
  readonly messageType: "export-diagram-svg" | "export-slides-pdf";
  readonly width: number;
  readonly height: number;
  readonly signal: AbortSignal;
}): Promise<Value | undefined> {
  const safeUrl = safeMediaUrl(options.url);

  if (!safeUrl) {
    throw new Error("Unsafe export target URL.");
  }

  const frameToken = `${options.framePrefix}${crypto.randomUUID()}`;
  const frame = document.createElement("iframe");

  frame.name = frameToken;
  frame.src = safeUrl;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:-10000px;width:${options.width}px;height:${options.height}px;opacity:0;pointer-events:none;border:0;`;
  document.body.append(frame);

  try {
    await waitForHiddenFrameLoad(frame, options.signal);

    return await awaitExportWithSignal(
      chrome.runtime.sendMessage({
        type: options.messageType,
        url: safeUrl,
        frameToken,
      }),
      options.signal,
    );
  } finally {
    frame.remove();
  }
}

function decodeSlidesExportPayload(
  response: ExportSlidesResponse | undefined,
): {
  readonly contents: Uint8Array;
  readonly extension: string;
  readonly mime: string;
} {
  if (!response?.pdfBase64 || response.ok === false) {
    throw new Error(response?.error || "Could not export slide deck.");
  }

  const pdfBytes = bytesFromBase64(response.pdfBase64);

  if (!pdfBytes.byteLength) {
    throw new Error("Empty slide deck PDF.");
  }

  return Object.freeze({
    contents: pdfBytes,
    extension: "pdf",
    mime: "application/pdf",
  });
}

export function createDocumentExportService(
  dependencies: DocumentExportDependencies,
) {
  function existingDocumentFilenameOnDisk(
    asset: TopicFileAsset,
    topicTitle: string,
    fallbackStem: string,
    usedFilenames: ReadonlySet<string>,
    folder = dependencies.currentDownloadSubfolder(),
    ordinalBySource?: ReadonlyMap<string, number>,
  ): string | null {
    const existingDownloads = dependencies.existingDownloads();

    if (!existingDownloads?.size) {
      return null;
    }

    if (asset.kind === "pdf") {
      const candidate = peekUniqueDocumentFilename(
        resolvedBatchAssetName(
          topicTitle,
          asset.filename,
          "pdf",
          fallbackStem,
          asset.sourceUrl,
          ordinalBySource,
        ),
        usedFilenames,
      );

      return dependencies.isAlreadyDownloadedFile(candidate, folder)
        ? candidate
        : null;
    }

    if (asset.kind !== "image") {
      const extension = inferGenericFileExtension(
        asset.filename,
        asset.contentType || "",
      );

      const candidate = peekUniqueDocumentFilename(
        resolvedBatchAssetName(
          topicTitle,
          asset.filename,
          extension,
          fallbackStem,
          asset.sourceUrl,
          ordinalBySource,
        ),
        usedFilenames,
      );

      return dependencies.isAlreadyDownloadedFile(candidate, folder)
        ? candidate
        : null;
    }

    const explicitMatch = /\.(png|jpe?g|webp|gif|svg|avif)$/i.exec(
      asset.filename.trim(),
    );

    const normalizedExplicit = explicitMatch
      ? explicitMatch[1].toLowerCase().replace("jpeg", "jpg")
      : "";

    const extensions = normalizedExplicit
      ? [
          normalizedExplicit,
          ...COMMON_IMAGE_EXTENSIONS.filter(
            (extension) => extension !== normalizedExplicit,
          ),
        ]
      : COMMON_IMAGE_EXTENSIONS;

    return findExistingFilenameByExtensions(
      existingDownloads,
      folder,
      (extension) =>
        peekUniqueDocumentFilename(
          resolvedBatchAssetName(
            topicTitle,
            asset.filename,
            extension,
            fallbackStem,
            asset.sourceUrl,
            ordinalBySource,
          ),
          usedFilenames,
        ),
      extensions,
    );
  }

  async function exportLinkPayload(
    link: TopicLinkAsset,
    signal: AbortSignal,
    onProgress?: (percentage: number) => void,
  ): Promise<{
    readonly contents: Uint8Array | string;
    readonly extension: string;
    readonly mime: string;
  }> {
    if (link.kind === "diagram") {
      const svg = await withExportDeadline(signal, async (attemptSignal) => {
        if (excalidrawJsonShare(link.url)) {
          return exportExcalidrawJsonSvg(link.url, attemptSignal);
        }

        if (isSharedExcalidrawSceneUrl(link.url)) {
          return exportSharedExcalidrawSvg(link.url, attemptSignal);
        }

        const diagramResponse =
          await exportViaHiddenFrame<ExportDiagramResponse>({
            url: link.url,
            framePrefix: "opfs-media-packager-diagram-frame:",
            messageType: "export-diagram-svg",
            width: 1280,
            height: 800,
            signal: attemptSignal,
          });

        if (!diagramResponse?.svg || diagramResponse.ok === false) {
          throw new Error(
            diagramResponse?.error || "Could not export Excalidraw diagram.",
          );
        }

        return diagramResponse.svg;
      });

      return Object.freeze({
        contents: svg,
        extension: "svg",
        mime: "image/svg+xml",
      });
    }

    const safeSlidesUrl = safeMediaUrl(link.url);

    if (!safeSlidesUrl) {
      throw new Error("Unsafe slides URL.");
    }

    const normalizedSlidesUrl = slidesStartUrl(safeSlidesUrl);

    if (isExcalidrawSlidesUrl(safeSlidesUrl)) {
      return exportExcalidrawSlidesPptx(
        normalizedSlidesUrl,
        signal,
        onProgress,
      );
    }

    const response = await exportViaHiddenFrame<ExportSlidesResponse>({
      url: normalizedSlidesUrl,
      framePrefix: "opfs-media-packager-slides-frame:",
      messageType: "export-slides-pdf",
      width: 1440,
      height: 810,
      signal,
    });

    return decodeSlidesExportPayload(response);
  }

  return Object.freeze({
    resolvedBatchAssetName,
    collectDocumentSourceUrls,
    existingDocumentFilenameOnDisk,
    exportLinkPayload,
  });
}
