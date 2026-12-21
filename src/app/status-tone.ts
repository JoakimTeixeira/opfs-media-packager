export type StatusTone = "neutral" | "info" | "success" | "warning" | "error";

const ERROR_PATTERNS = [
  "failed",
  "error",
  "unavailable",
  "could not",
  "interrupted",
  "access denied",
  "unsafe",
];

const WARNING_PATTERNS = [
  "cancelled",
  "paused",
  "rate limit",
  "busy",
  "skipped",
  "subtitle unavailable",
];

const SUCCESS_PATTERNS = [
  "finished",
  "saved",
  "copied",
  "already present",
  "already downloaded",
];

function includesAny(text: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => text.includes(pattern));
}

/**
 * Classifies a user-facing status heading into a semantic visual tone so
 * success, warning, error, and in-progress messages are immediately legible.
 */
export function inferStatusTone(title: string): StatusTone {
  const normalized = title.trim().toLowerCase();

  if (!normalized) {
    return "neutral";
  }

  if (normalized.includes("subtitle unavailable")) {
    return "warning";
  }

  if (includesAny(normalized, ERROR_PATTERNS)) {
    return "error";
  }

  if (includesAny(normalized, WARNING_PATTERNS)) {
    return "warning";
  }

  if (includesAny(normalized, SUCCESS_PATTERNS)) {
    return "success";
  }

  if (normalized.endsWith("…") || normalized.endsWith("...")) {
    return "info";
  }

  return "neutral";
}
