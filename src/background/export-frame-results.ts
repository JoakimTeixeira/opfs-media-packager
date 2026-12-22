import {
  buildPdfFromJpegPages,
  jpegDimensions,
  type PdfJpegPage,
} from "../lib/materials/pdf-builder.ts";
import { base64FromBytes, bytesFromBase64 } from "../background-media.ts";
import type { ExternalRecord } from "../lib/security/external-values.ts";

const DEFAULT_SLIDE_WIDTH = 1_440;
const DEFAULT_SLIDE_HEIGHT = 810;

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function svgFromExportOutcome(outcome: ExternalRecord): string | null {
  if (
    outcome.ok !== true ||
    typeof outcome.svg !== "string" ||
    !outcome.svg.includes("<svg") ||
    !outcome.svg.includes("</svg>")
  ) {
    return null;
  }

  return outcome.svg;
}

type PptxExportOutcome =
  | { readonly ok: true; readonly pptxBase64: string }
  | { readonly ok: false; readonly error: string };

type PdfExportOutcome =
  | {
      readonly ok: true;
      readonly pdfBase64: string;
      readonly pageCount: number;
    }
  | { readonly ok: false; readonly error: string };

export function pptxExportOutcome(
  outcome: ExternalRecord | null,
): PptxExportOutcome {
  if (
    outcome?.ok === true &&
    typeof outcome.pptxBase64 === "string" &&
    outcome.pptxBase64.length > 0
  ) {
    return { ok: true, pptxBase64: outcome.pptxBase64 };
  }

  return {
    ok: false,
    error:
      typeof outcome?.error === "string" && outcome.error
        ? outcome.error
        : "Excalidraw PPTX export produced invalid output.",
  };
}

export function pdfExportOutcome(
  outcome: ExternalRecord | null,
): PdfExportOutcome {
  const rawFrames = Array.isArray(outcome?.frames)
    ? outcome.frames.filter(
        (item): item is string =>
          typeof item === "string" && item.startsWith("data:image/"),
      )
    : [];

  if (outcome?.ok !== true || !rawFrames.length) {
    return {
      ok: false,
      error:
        typeof outcome?.error === "string" && outcome.error
          ? outcome.error
          : "Headless slide capture produced no frames.",
    };
  }

  const pages: PdfJpegPage[] = rawFrames.map((dataUrl) => {
    const base64 = dataUrl.replace(/^data:image\/jpe?g;base64,/i, "");
    const bytes = bytesFromBase64(base64);

    const dimensions = jpegDimensions(bytes) || {
      width: DEFAULT_SLIDE_WIDTH,
      height: DEFAULT_SLIDE_HEIGHT,
    };

    return Object.freeze({
      bytes,
      width: dimensions.width,
      height: dimensions.height,
    });
  });

  return {
    ok: true,
    pdfBase64: base64FromBytes(buildPdfFromJpegPages(pages)),
    pageCount: pages.length,
  };
}
