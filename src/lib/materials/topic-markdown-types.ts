import type { ExternalValue } from "../security/external-values.ts";

export const BLOCK_TIPTAP_TYPES = new Set([
  "heading",
  "paragraph",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
]);

export interface TiptapMark {
  readonly type?: ExternalValue;
  readonly attrs?: ExternalValue;
}

export interface TiptapNode {
  readonly type?: ExternalValue;
  readonly attrs?: ExternalValue;
  readonly text?: ExternalValue;
  readonly marks?: readonly TiptapMark[];
  readonly content?: readonly TiptapNode[];
}

export interface TiptapEntityRef {
  readonly title: string;
  readonly url: string;
}
