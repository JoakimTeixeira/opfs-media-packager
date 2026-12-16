import type { ExternalRecord } from "../lib/security/external-values.ts";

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
