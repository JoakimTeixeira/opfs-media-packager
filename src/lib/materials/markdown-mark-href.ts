import {
  externalRecord,
  type ExternalValue,
} from "../security/external-values.ts";
import type { TiptapMark } from "./topic-markdown-types.ts";

export function firstMarkdownMarkHref(
  marks: readonly TiptapMark[] | undefined,
  resolveHref: (value: ExternalValue) => string | null,
): string | null {
  if (!marks) {
    return null;
  }

  for (const mark of marks) {
    if (mark.type !== "link") {
      continue;
    }

    const attributes = externalRecord(mark.attrs);
    const href = resolveHref(attributes?.href ?? attributes?.url);

    if (href) {
      return href;
    }
  }

  return null;
}
