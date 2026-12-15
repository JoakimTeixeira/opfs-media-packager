import { safeMediaUrl } from "../security/security.ts";
import {
  activeStorageBlobUrl,
  canonicalDocumentUrlKey,
  filenameFromUrl,
} from "./topic-asset-urls.ts";
import type { TopicCompanionDocuments } from "./topic-assets.ts";

const pdfKind = "pdf";

/** Reclassifies PDF exports reported as slide links before showing or queuing them. */
export function recoverPdfSlideLinks(
  documents: TopicCompanionDocuments,
): TopicCompanionDocuments {
  const pdfs = [...documents.pdfs];
  const knownPdfs = new Set<string>();

  for (const pdf of pdfs) {
    knownPdfs.add(canonicalDocumentUrlKey(pdf.url, pdfKind));

    if (pdf.fallbackUrl) {
      knownPdfs.add(canonicalDocumentUrlKey(pdf.fallbackUrl, pdfKind));
    }
  }

  const slides = documents.slides.filter((slide) => {
    const url = safeMediaUrl(slide.url);

    if (!url || !/\.pdf$/i.test(new URL(url).pathname)) {
      return true;
    }

    const key = canonicalDocumentUrlKey(url, pdfKind);

    if (knownPdfs.has(key)) {
      return false;
    }

    const fallbackUrl = activeStorageBlobUrl(url);

    knownPdfs.add(key);

    pdfs.push({
      kind: pdfKind,
      url,
      // Stryker disable next-line StringLiteral: the PDF path already guarantees a filename.
      filename: filenameFromUrl(url, "document.pdf"),
      ...(fallbackUrl ? { fallbackUrl } : {}),
      ...(slide.sourceUrl ? { sourceUrl: slide.sourceUrl } : {}),
    });

    return false;
  });

  return Object.freeze({
    ...documents,
    pdfs: Object.freeze(pdfs),
    slides: Object.freeze(slides),
  });
}
