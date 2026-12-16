import {
  activeStorageBlobUrl,
  filenameFromUrl,
  isExcalidrawUrl,
  isSlidesDeckUrl,
  PDF_EXTENSION_PATTERN,
  resolveSafeUrl,
} from "./topic-asset-urls.ts";
import type {
  TopicCompanionDocuments,
  TopicFileAsset,
  TopicLinkAsset,
} from "./topic-assets.ts";

export interface DocumentCollector {
  readonly addImage: (
    asset: TopicFileAsset,
    extraAliases?: readonly (string | null)[],
  ) => void;
  readonly addPdf: (asset: TopicFileAsset) => void;
  readonly addFile: (asset: TopicFileAsset) => void;
  readonly addLink: (rawUrl: string, title: string, pageUrl: string) => void;
  readonly build: (markdown: string) => TopicCompanionDocuments;
}

export function createDocumentCollector(): DocumentCollector {
  const images: TopicFileAsset[] = [];
  const pdfs: TopicFileAsset[] = [];
  const files: TopicFileAsset[] = [];
  const diagrams: TopicLinkAsset[] = [];
  const slides: TopicLinkAsset[] = [];
  const seenImages = new Set<string>();
  const seenPdfs = new Set<string>();
  const seenFiles = new Set<string>();
  const seenDiagrams = new Set<string>();
  const seenSlides = new Set<string>();

  const addImage = (
    asset: TopicFileAsset,
    extraAliases: readonly (string | null)[] = [],
  ): void => {
    const candidateImageUrls = [
      asset.url,
      asset.fallbackUrl ?? null,
      ...extraAliases,
    ].filter((candidateUrl): candidateUrl is string => Boolean(candidateUrl));

    if (candidateImageUrls.some((candidate) => seenImages.has(candidate))) {
      return;
    }

    for (const candidate of candidateImageUrls) {
      seenImages.add(candidate);
    }

    images.push(Object.freeze(asset));
  };

  const addPdf = (asset: TopicFileAsset): void => {
    if (seenPdfs.has(asset.url)) {
      return;
    }

    seenPdfs.add(asset.url);
    pdfs.push(Object.freeze(asset));
  };

  const addFile = (asset: TopicFileAsset): void => {
    if (seenFiles.has(asset.url)) {
      return;
    }

    seenFiles.add(asset.url);
    files.push(Object.freeze(asset));
  };

  const addLink = (rawUrl: string, title: string, pageUrl: string): void => {
    const resolvedUrl = resolveSafeUrl(rawUrl, pageUrl);

    if (!resolvedUrl) {
      return;
    }

    const urlPathname = new URL(resolvedUrl).pathname;

    if (PDF_EXTENSION_PATTERN.test(urlPathname)) {
      const directStorageUrl = activeStorageBlobUrl(resolvedUrl);

      addPdf({
        kind: "pdf",
        url: resolvedUrl,
        ...(directStorageUrl && directStorageUrl !== resolvedUrl
          ? { fallbackUrl: directStorageUrl }
          : {}),
        filename: filenameFromUrl(resolvedUrl, "document.pdf"),
      });

      return;
    }

    if (isSlidesDeckUrl(resolvedUrl, title)) {
      if (seenSlides.has(resolvedUrl)) {
        return;
      }

      seenSlides.add(resolvedUrl);

      slides.push(
        Object.freeze({
          kind: "slides",
          url: resolvedUrl,
          title: title.trim() || "Slides",
        }),
      );

      return;
    }

    if (isExcalidrawUrl(resolvedUrl)) {
      if (seenDiagrams.has(resolvedUrl)) {
        return;
      }

      seenDiagrams.add(resolvedUrl);

      diagrams.push(
        Object.freeze({
          kind: "diagram",
          url: resolvedUrl,
          title: title.trim() || "Excalidraw diagram",
        }),
      );
    }
  };

  const build = (markdown: string): TopicCompanionDocuments =>
    Object.freeze({
      markdown,
      images: Object.freeze(images),
      pdfs: Object.freeze(pdfs),
      ...(files.length ? { files: Object.freeze(files) } : {}),
      diagrams: Object.freeze(diagrams),
      slides: Object.freeze(slides),
    });

  return { addImage, addPdf, addFile, addLink, build };
}
