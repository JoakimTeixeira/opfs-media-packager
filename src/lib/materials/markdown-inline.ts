import {
  externalRecord,
  type ExternalRecord,
} from "../security/external-values.ts";
import { safeMarkdownHref } from "./markdown-links.ts";
import { firstMarkdownMarkHref } from "./markdown-mark-href.ts";
import { sanitizeMarkdownText } from "./markdown-text.ts";
import type {
  TiptapEntityRef,
  TiptapMark,
  TiptapNode,
} from "./topic-markdown.ts";

export interface RenderContext {
  readonly depth: number;
  readonly pageUrl?: string;
  readonly entitiesBySgid?: ReadonlyMap<string, TiptapEntityRef>;
}

export const SKIP_TIPTAP_MEDIA_TYPES = new Set([
  "image",
  "file",
  "attachment",
  "video",
  "audio",
]);

export function stringAttr(
  record: ExternalRecord | null,
  ...keys: readonly string[]
): string {
  if (!record) {
    return "";
  }

  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return "";
}

function wrapWithPreservedSpaces(
  text: string,
  prefix: string,
  suffix: string,
): string {
  const leadLen = text.length - text.trimStart().length;
  const trailEnd = text.trimEnd().length;

  if (leadLen >= trailEnd) {
    return text;
  }

  const leading = text.slice(0, leadLen);
  const core = text.slice(leadLen, trailEnd);
  const trailing = text.slice(trailEnd);

  return `${leading}${prefix}${core}${suffix}${trailing}`;
}

export function longestBacktickRun(value: string): number {
  const matches = value.match(/`+/g);

  if (!matches) {
    return 0;
  }

  return matches.reduce((best, run) => Math.max(best, run.length), 0);
}

function wrapInlineCode(text: string): string {
  const leadLen = text.length - text.trimStart().length;
  const trailEnd = text.trimEnd().length;
  const core = text.slice(leadLen, trailEnd);
  const maxTicks = longestBacktickRun(core);
  const fence = "`".repeat(maxTicks + 1);
  const pad = core.startsWith("`") || core.endsWith("`") ? " " : "";

  return `${text.slice(0, leadLen)}${fence}${pad}${core}${pad}${fence}${text.slice(trailEnd)}`;
}

function markTypesSet(marks: readonly TiptapMark[]): Set<string> {
  return new Set(
    marks.map((mark) =>
      typeof mark.type === "string" ? mark.type.toLowerCase() : "",
    ),
  );
}

function applyStyleMarks(text: string, marks: readonly TiptapMark[]): string {
  if (!marks.length || !text.trim()) {
    return text;
  }

  const types = markTypesSet(marks);
  const withCode = types.has("code") ? wrapInlineCode(text) : text;
  const hasItalic = types.has("italic") || types.has("em");

  const withItalic = hasItalic
    ? wrapWithPreservedSpaces(withCode, "*", "*")
    : withCode;

  const hasBold = types.has("bold") || types.has("strong");

  const withBold = hasBold
    ? wrapWithPreservedSpaces(withItalic, "**", "**")
    : withItalic;

  const hasStrike = types.has("strike") || types.has("s") || types.has("del");

  return hasStrike ? wrapWithPreservedSpaces(withBold, "~~", "~~") : withBold;
}

function findLinkHref(
  marks: readonly TiptapMark[] | undefined,
  pageUrl?: string,
): string | null {
  return firstMarkdownMarkHref(marks, (value) =>
    safeMarkdownHref(value, pageUrl),
  );
}

export function extractMediaCaptionLink(
  node: TiptapNode,
  context: Pick<RenderContext, "pageUrl" | "entitiesBySgid">,
): string {
  const attributes = externalRecord(node.attrs);

  const caption = sanitizeMarkdownText(
    stringAttr(attributes, "caption", "title", "alt"),
  );

  const attrHref = safeMarkdownHref(
    attributes?.href ?? attributes?.link,
    context.pageUrl,
  );

  const markHref = findLinkHref(node.marks, context.pageUrl);
  const href = attrHref || markHref;

  if (caption && href) {
    return `[${caption}](${href})`;
  }

  if (Array.isArray(node.content) && node.content.length > 0) {
    const nested = renderInlineNodes(node.content, context);

    return nested.includes("](") ? nested : "";
  }

  return "";
}

function extractEntityLabel(node: TiptapNode): string {
  const attributes = externalRecord(node.attrs);

  return sanitizeMarkdownText(
    stringAttr(
      attributes,
      "label",
      "title",
      "name",
      "display_name",
      "text",
      "button_text",
    ),
  );
}

function rawNodeLinkCandidate(
  attributes: ExternalRecord | null,
  entityReference: TiptapEntityRef | undefined,
): unknown {
  return entityReference
    ? entityReference.url
    : (attributes?.url ?? attributes?.href ?? attributes?.src);
}

function resolveEntityOrLinkTarget(
  node: TiptapNode,
  type: string,
  context: Pick<RenderContext, "pageUrl" | "entitiesBySgid">,
): { readonly label: string; readonly href: string | null } {
  const attributes = externalRecord(node.attrs);
  const sgid = typeof attributes?.sgid === "string" ? attributes.sgid : "";

  const entityReference =
    (type === "entity" || type === "embed") && sgid
      ? context.entitiesBySgid?.get(sgid)
      : undefined;

  const label =
    (entityReference ? sanitizeMarkdownText(entityReference.title) : "") ||
    extractEntityLabel(node);

  const href = safeMarkdownHref(
    rawNodeLinkCandidate(attributes, entityReference),
    context.pageUrl,
  );

  return { label, href };
}

function renderEntityOrLinkNode(
  node: TiptapNode,
  type: string,
  context: Pick<RenderContext, "pageUrl" | "entitiesBySgid">,
): string {
  const { label, href } = resolveEntityOrLinkTarget(node, type, context);

  if (href) {
    return applyStyleMarks(`[${label || href}](${href})`, node.marks ?? []);
  }

  if (label) {
    return applyStyleMarks(label, node.marks ?? []);
  }

  if (Array.isArray(node.content)) {
    return renderInlineNodes(node.content, context);
  }

  return "";
}

function renderUnlinkedInlineNode(
  node: TiptapNode,
  context: Pick<RenderContext, "pageUrl" | "entitiesBySgid">,
): string {
  const type = typeof node.type === "string" ? node.type : "";

  if (type === "text") {
    const raw =
      typeof node.text === "string" ? sanitizeMarkdownText(node.text) : "";

    return applyStyleMarks(raw, node.marks ?? []);
  }

  if (type === "hardBreak") {
    return "  \n";
  }

  if (SKIP_TIPTAP_MEDIA_TYPES.has(type)) {
    return extractMediaCaptionLink(node, context);
  }

  return renderEntityOrLinkNode(node, type, context);
}

export function renderInlineNodes(
  nodes: readonly TiptapNode[] | undefined,
  context: Pick<RenderContext, "pageUrl" | "entitiesBySgid">,
): string {
  if (!nodes || nodes.length === 0) {
    return "";
  }

  const parts: string[] = [];
  const pendingLink = { href: "", chunks: [] as string[] };

  const flushPendingLink = (): void => {
    if (!pendingLink.href) {
      return;
    }

    const combined = pendingLink.chunks.join("");

    const wrapped = wrapWithPreservedSpaces(
      combined,
      "[",
      `](${pendingLink.href})`,
    );

    parts.push(wrapped);
    pendingLink.href = "";
    pendingLink.chunks = [];
  };

  for (const node of nodes) {
    const linkHref = findLinkHref(node.marks, context.pageUrl);
    const rendered = renderUnlinkedInlineNode(node, context);

    if (linkHref && rendered) {
      if (pendingLink.href && pendingLink.href !== linkHref) {
        flushPendingLink();
      }

      pendingLink.href = linkHref;
      pendingLink.chunks.push(rendered);
      continue;
    }

    flushPendingLink();

    if (rendered) {
      parts.push(rendered);
    }
  }

  flushPendingLink();

  return parts.join("");
}
