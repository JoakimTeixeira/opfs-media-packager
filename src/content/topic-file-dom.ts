import { activeStorageBlobUrl } from "../lib/materials/topic-assets.ts";
import { dataAttributeValue } from "../lib/shared/dom.ts";
import {
  cleanText,
  elementTextLines,
  tryParseUrl,
} from "./topic-outline-dom.ts";

interface DomTopicImageInput {
  readonly url: string;
  readonly alt?: string;
  readonly filename?: string;
}

export interface DomTopicLinkInput {
  readonly url: string;
  readonly text?: string;
}

interface DomTopicFileInput {
  readonly url: string;
  readonly filename?: string;
}

interface TopicFileDomDependencies {
  readonly isOutsideTopicBody: (
    element: Element,
    boundary: Element | null,
  ) => boolean;
}

function fileCardName(card: Element, resolvedUrl: string): string {
  const lines = elementTextLines(card);

  const fileLine = lines.find(
    (line) => /\.pdf$/i.test(line) || /^[^/\\]+\.[a-z0-9]{2,5}$/i.test(line),
  );

  if (fileLine) {
    return fileLine;
  }

  return filenameFromUrlPath(resolvedUrl) || cleanText(card.textContent || "");
}

function isDomFilePreviewImage(imageElement: Element): boolean {
  const alt = cleanText(imageElement.getAttribute("alt") || "");

  if (/^(?:pr[eé]-?visualiza[cç][aã]o do arquivo|file preview)$/i.test(alt)) {
    return true;
  }

  const rawSrc = resolveDomElementUrl(
    imageElement.getAttribute("src") ||
      dataAttributeValue(imageElement, "src") ||
      "",
  );

  const blobUrl = rawSrc ? activeStorageBlobUrl(rawSrc) || rawSrc : "";

  if (blobUrl && /\.pdf(?:$|[?#])/i.test(blobUrl)) {
    return true;
  }

  const parent = imageElement.parentElement;
  const container = parent?.parentElement || parent;

  return Boolean(
    container?.querySelector(
      'button[aria-label="Visualizar prévia"], button[aria-label="Preview file"], svg[data-name="file-pdf"]',
    ),
  );
}

function isExcludedTopicImage(
  imageElement: Element,
  commentsBoundary: Element | null,
  isOutsideTopicBody: TopicFileDomDependencies["isOutsideTopicBody"],
): boolean {
  return Boolean(
    imageElement.classList.contains("ProseMirror-separator") ||
    isDomFilePreviewImage(imageElement) ||
    imageElement.closest(
      '[data-testid="editor-content-blocks-file-card"], .node-embed, [data-testid*="embed" i], [class*="oembed" i], [data-component="VideoPlayer"], action-text-attachment[content-type*="video"], media-theme, media-controller, hls-video, mux-video, video',
    ) ||
    isOutsideTopicBody(imageElement, commentsBoundary),
  );
}

function resolveDomElementUrl(rawAttr: string): string {
  const trimmed = rawAttr.trim();

  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    /^(?:data|blob|javascript):/i.test(trimmed)
  ) {
    return "";
  }

  const parsed = tryParseUrl(trimmed, document.baseURI);

  if (
    !parsed ||
    (parsed.protocol !== "https:" && parsed.protocol !== "http:")
  ) {
    return "";
  }

  return parsed.href;
}

function filenameFromUrlPath(rawUrl: string): string {
  const parsed = tryParseUrl(rawUrl);

  if (!parsed) {
    return "";
  }

  const segment =
    parsed.pathname
      .split("/")
      .findLast((pathSegment) => pathSegment.length > 0) ?? "";

  if (!segment) {
    return "";
  }

  try {
    return decodeURIComponent(segment).trim();
  } catch {
    return segment.trim();
  }
}

function enclosingPreviewCard(preview: Element): Element {
  const wrapper = preview.parentElement?.parentElement;

  if (
    wrapper &&
    (wrapper.querySelector('svg[data-name="file-pdf"]') ||
      /\.pdf\b/i.test(wrapper.textContent || ""))
  ) {
    return wrapper;
  }

  return preview.parentElement || preview;
}

function topicImageFilename(imageElement: Element, url: string): string {
  return (
    (
      dataAttributeValue(imageElement, "filename") ||
      imageElement.getAttribute("title") ||
      imageElement
        .closest("action-text-attachment")
        ?.getAttribute("filename") ||
      ""
    ).trim() || filenameFromUrlPath(url)
  );
}

export function createTopicFileDomService(
  dependencies: TopicFileDomDependencies,
) {
  const { isOutsideTopicBody } = dependencies;

  function createDomDownloadAttachment(
    anchor: Element,
    commentsBoundary: Element | null,
    seen: Set<string>,
  ): DomTopicFileInput | null {
    if (isOutsideTopicBody(anchor, commentsBoundary)) {
      return null;
    }

    const url = resolveDomElementUrl(anchor.getAttribute("href") || "");

    if (!url || seen.has(url)) {
      return null;
    }

    seen.add(url);

    const downloadAttr = (anchor.getAttribute("download") || "").trim();

    const textName =
      cleanText(anchor.querySelector(".truncate")?.textContent || "") ||
      cleanText(anchor.textContent || "");

    const filename = downloadAttr || textName || filenameFromUrlPath(url);

    return { url, ...(filename ? { filename } : {}) };
  }

  function collectDomTopicImages(
    root: Element,
    commentsBoundary: Element | null,
  ): DomTopicImageInput[] {
    const images: DomTopicImageInput[] = [];

    for (const imageElement of root.querySelectorAll("img")) {
      if (
        isExcludedTopicImage(
          imageElement,
          commentsBoundary,
          isOutsideTopicBody,
        )
      ) {
        continue;
      }

      const url = resolveDomElementUrl(
        imageElement.getAttribute("src") ||
          dataAttributeValue(imageElement, "src") ||
          "",
      );

      if (!url) {
        continue;
      }

      const alt = (imageElement.getAttribute("alt") || "").trim();
      const filename = topicImageFilename(imageElement, url);

      images.push({
        url,
        ...(alt ? { alt } : {}),
        ...(filename ? { filename } : {}),
      });
    }

    return images;
  }

  function collectDomActionTextAttachments(
    root: Element,
    commentsBoundary: Element | null,
    links: DomTopicLinkInput[],
  ): void {
    for (const attachment of root.querySelectorAll("action-text-attachment")) {
      if (isOutsideTopicBody(attachment, commentsBoundary)) {
        continue;
      }

      const url = resolveDomElementUrl(attachment.getAttribute("url") || "");

      if (!url) {
        continue;
      }

      const contentType = (
        attachment.getAttribute("content-type") || ""
      ).trim();

      const name = (attachment.getAttribute("filename") || "").trim();

      if (
        /^application\/pdf\b/i.test(contentType) ||
        /\.pdf(?:$|[?#])/i.test(url) ||
        /\.pdf$/i.test(name)
      ) {
        links.push({
          url,
          text: name || filenameFromUrlPath(url) || "document.pdf",
        });
      }
    }
  }

  function recordDomFileCardPreview(
    card: Element,
    preview: Element | null,
    seenUrls: Set<string>,
    images: DomTopicImageInput[],
    links: DomTopicLinkInput[],
  ): void {
    const imgSrc = resolveDomElementUrl(preview?.getAttribute("src") || "");

    if (!imgSrc) {
      return;
    }

    const resolvedUrl = activeStorageBlobUrl(imgSrc) || imgSrc;

    if (seenUrls.has(resolvedUrl)) {
      return;
    }

    seenUrls.add(resolvedUrl);

    const cardFilename = fileCardName(card, resolvedUrl);

    if (/\.pdf(?:$|[?#])/i.test(resolvedUrl) || /\.pdf\b/i.test(cardFilename)) {
      links.push({ url: resolvedUrl, text: cardFilename });

      return;
    }

    if (/\.(?:png|jpe?g|webp|gif|bmp|avif)(?:$|[?#])/i.test(resolvedUrl)) {
      images.push({
        url: resolvedUrl,
        ...(cardFilename ? { filename: cardFilename } : {}),
      });
    }
  }

  function collectDomTopicFileCards(
    root: Element,
    commentsBoundary: Element | null,
    images: DomTopicImageInput[],
    links: DomTopicLinkInput[],
  ): void {
    const seenUrls = new Set<string>();

    for (const card of root.querySelectorAll(
      '[data-testid="editor-content-blocks-file-card"]',
    )) {
      if (isOutsideTopicBody(card, commentsBoundary)) {
        continue;
      }

      recordDomFileCardPreview(
        card,
        card.querySelector("img"),
        seenUrls,
        images,
        links,
      );
    }

    for (const preview of root.querySelectorAll("img")) {
      if (
        preview.closest('[data-testid="editor-content-blocks-file-card"]') ||
        !isDomFilePreviewImage(preview) ||
        isOutsideTopicBody(preview, commentsBoundary)
      ) {
        continue;
      }

      recordDomFileCardPreview(
        enclosingPreviewCard(preview),
        preview,
        seenUrls,
        images,
        links,
      );
    }
  }

  function collectDomTopicAnchors(
    root: Element,
    commentsBoundary: Element | null,
    links: DomTopicLinkInput[],
  ): void {
    for (const anchor of root.querySelectorAll("a[href]")) {
      if (isOutsideTopicBody(anchor, commentsBoundary)) {
        continue;
      }

      const url = resolveDomElementUrl(anchor.getAttribute("href") || "");

      if (!url) {
        continue;
      }

      links.push({ url, text: cleanText(anchor.textContent || "") });
    }
  }

  function collectDomDownloadAttachments(
    root: Element,
    commentsBoundary: Element | null,
  ): DomTopicFileInput[] {
    const seen = new Set<string>();
    const files: DomTopicFileInput[] = [];

    for (const anchor of root.querySelectorAll("a[href][download]")) {
      const file = createDomDownloadAttachment(anchor, commentsBoundary, seen);

      if (file) {
        files.push(file);
      }
    }

    return files;
  }

  return Object.freeze({
    collectDomActionTextAttachments,
    collectDomDownloadAttachments,
    collectDomTopicAnchors,
    collectDomTopicFileCards,
    collectDomTopicImages,
    filenameFromUrlPath,
    resolveDomElementUrl,
  });
}
