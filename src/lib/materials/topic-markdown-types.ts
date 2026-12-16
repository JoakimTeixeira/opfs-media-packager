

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
  readonly type?: unknown;
  readonly attrs?: unknown;
}

export interface TiptapNode {
  readonly type?: unknown;
  readonly attrs?: unknown;
  readonly text?: unknown;
  readonly marks?: readonly TiptapMark[];
  readonly content?: readonly TiptapNode[];
}

export interface TiptapEntityRef {
  readonly title: string;
  readonly url: string;
}
