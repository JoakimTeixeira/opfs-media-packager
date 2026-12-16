import { safeMediaUrl } from "../lib/security/security.ts";
import { trimTrailingCharacters } from "../lib/shared/text-normalization.ts";
import { streamIdentity } from "../lib/media/stream-identity.ts";
import type { ProbedStream } from "./types.ts";

export function isPresent<Value>(
  value: Value | null | undefined,
): value is Value {
  return value !== null && value !== undefined;
}

export function normalizedOutlineUrl(rawUrl: string): string {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return "";
  }

  try {
    const parsed = new URL(safe);

    return `${parsed.origin}${trimTrailingCharacters(parsed.pathname, "/")}`.toLowerCase();
  } catch {
    return "";
  }
}

export function detectedStreamKey(stream: ProbedStream): string {
  return streamIdentity(stream.url) || stream.key || stream.url;
}
