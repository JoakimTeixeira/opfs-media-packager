import { emptyTopicCompanionDocuments } from "./topic-asset-availability.ts";
import type {
  EmbeddedVideoLink,
  TopicCompanionDocuments,
} from "./topic-asset-types.ts";

export { emptyTopicCompanionDocuments } from "./topic-asset-availability.ts";
export type {
  EmbeddedVideoLink,
  TopicCompanionDocuments,
  TopicFileAsset,
  TopicFileAssetKind,
  TopicLinkAsset,
  TopicMarkdownNote,
} from "./topic-asset-types.ts";
export {
  isSingleLinkStubDocuments,
  mergeTopicCompanionDocuments,
} from "./topic-asset-merge.ts";
import {
  SGID_LINK_NODE_TYPES,
  EMBED_LINK_NODE_TYPES,
  firstNonEmptyAttr,
  extractNodeLinkHref,
  extractRichTextBodyNode,
  extractBodyChildren,
  buildTiptapEntityMap,
} from "./topic-rich-text-links.ts";

export {
  buildTiptapEntityMap,
  extractRichTextLinkedPostUrls,
} from "./topic-rich-text-links.ts";
import { collectAttachments } from "./topic-asset-attachments.ts";

export {
  extractTopicFileAttachments,
  inferAttachedDocumentKind,
  isAttachedDocumentKind,
} from "./topic-asset-attachments.ts";
import {
  createDocumentCollector,
  type DocumentCollector,
} from "./topic-asset-collector.ts";
import {
  basenameFromString,
  filenameFromUrl,
  stringField,
  resolveSafeUrl,
  activeStorageBlobUrl,
} from "./topic-asset-urls.ts";
import { withEmbeddedVideoMarkdown } from "./topic-embedded-video.ts";
import { externalRecord } from "../security/external-values.ts";
import {
  htmlBodyToMarkdown,
  tiptapJsonToMarkdown,
  type TiptapEntityRef,
  type TiptapNode,
} from "./topic-markdown.ts";

export {
  normalizeEmbeddedVideoUrl,
  extractFeaturedMediaEmbed,
  withEmbeddedVideoMarkdown,
} from "./topic-embedded-video.ts";
export {
  activeStorageBlobUrl,
  isExcalidrawUrl,
  isExcalidrawSlidesUrl,
  isSlidesDeckUrl,
  canonicalDocumentUrlKey,
} from "./topic-asset-urls.ts";
export { prefixedDocumentFilename } from "./topic-asset-filenames.ts";
export {
  extractQuizMarkdown,
  formatQuizMarkdown,
  type QuizQuestionInput,
} from "./topic-quiz-markdown.ts";
export {
  countTopicCompanionDocuments,
  summarizeTopicCompanionDocuments,
  isTopicDownloadableForMode,
} from "./topic-asset-availability.ts";

function collectBodyImageNode(
  node: TiptapNode,
  pageUrl: string,
  collector: DocumentCollector,
  seenSignedIds: Set<string>,
): void {
  const attributes = externalRecord(node.attrs);

  if (!attributes) {
    return;
  }

  const signedId =
    stringField(attributes.signed_id) || stringField(attributes.signedId);

  if (signedId && seenSignedIds.has(signedId)) {
    return;
  }

  const url = resolveSafeUrl(attributes.url ?? attributes.src, pageUrl);

  if (!url) {
    return;
  }

  const fallbackUrl = activeStorageBlobUrl(url) || undefined;

  const filename =
    basenameFromString(
      stringField(attributes.filename) || stringField(attributes.title),
    ) || filenameFromUrl(url, "image.png");

  collector.addImage({
    kind: "image",
    url,
    ...(fallbackUrl && fallbackUrl !== url ? { fallbackUrl } : {}),
    filename,
  });
}

function embeddedNodeLinkTarget(
  node: TiptapNode,
  type: string,
  entitiesBySgid: ReadonlyMap<string, TiptapEntityRef>,
): { readonly url: string; readonly title: string } | null {
  const attributes = externalRecord(node.attrs);

  if (SGID_LINK_NODE_TYPES.has(type)) {
    const entityReference = entitiesBySgid.get(stringField(attributes?.sgid));

    if (entityReference) {
      return entityReference;
    }
  }

  if (!EMBED_LINK_NODE_TYPES.has(type)) {
    return null;
  }

  const rawUrl = firstNonEmptyAttr(attributes, ["src", "url", "href"]);

  if (!rawUrl) {
    return null;
  }

  return {
    url: rawUrl,
    title: firstNonEmptyAttr(attributes, ["title", "label"]),
  };
}

function collectEmbeddedNodeLink(
  node: TiptapNode,
  type: string,
  pageUrl: string,
  collector: DocumentCollector,
  entitiesBySgid: ReadonlyMap<string, TiptapEntityRef>,
): void {
  const target = embeddedNodeLinkTarget(node, type, entitiesBySgid);

  if (target) {
    collector.addLink(target.url, target.title, pageUrl);
  }
}

interface RichTextCollectionContext {
  readonly pageUrl: string;
  readonly collector: DocumentCollector;
  readonly seenSignedIds: Set<string>;
  readonly entitiesBySgid: ReadonlyMap<string, TiptapEntityRef>;
}

function walkBodyNodes(
  nodes: readonly TiptapNode[] | undefined,
  context: RichTextCollectionContext,
): void {
  if (!nodes) {
    return;
  }

  const { pageUrl, collector, seenSignedIds, entitiesBySgid } = context;
  const pendingLink = { href: "", chunks: [] as string[] };

  const flushLink = (): void => {
    if (!pendingLink.href) {
      return;
    }

    collector.addLink(pendingLink.href, pendingLink.chunks.join(""), pageUrl);
    pendingLink.href = "";
    pendingLink.chunks = [];
  };

  for (const node of nodes) {
    if (node.type === "image") {
      flushLink();
      collectBodyImageNode(node, pageUrl, collector, seenSignedIds);
      continue;
    }

    const type = typeof node.type === "string" ? node.type : "";

    collectEmbeddedNodeLink(node, type, pageUrl, collector, entitiesBySgid);

    const linkHref = extractNodeLinkHref(node.marks, pageUrl);

    if (linkHref && node.type === "text" && typeof node.text === "string") {
      if (pendingLink.href && pendingLink.href !== linkHref) {
        flushLink();
      }

      pendingLink.href = linkHref;
      pendingLink.chunks.push(node.text);
      continue;
    }

    flushLink();

    walkBodyNodes(node.content, context);
  }

  flushLink();
}

/**
 * Extracts item Markdown and downloadable/linked assets (images, PDFs,
 * Excalidraw diagrams, and slide decks) from a TipTap rich-text payload.
 */
export function extractTopicCompanionDocumentsFromRichText(
  richTextBody: unknown,
  options: {
    readonly title?: string;
    readonly pageUrl: string;
    readonly embeddedVideo?: EmbeddedVideoLink | null;
  },
): TopicCompanionDocuments {
  const record = externalRecord(richTextBody);

  if (!record) {
    return withEmbeddedVideoMarkdown(
      emptyTopicCompanionDocuments(),
      options.embeddedVideo,
      options.title,
    );
  }

  const collector = createDocumentCollector();
  const seenSignedIds = new Set<string>();
  const entitiesBySgid = buildTiptapEntityMap(record, options.pageUrl);

  collectAttachments(
    record.inline_attachments,
    options.pageUrl,
    collector,
    seenSignedIds,
  );

  collectAttachments(
    record.attachments,
    options.pageUrl,
    collector,
    seenSignedIds,
  );

  const bodyNode = extractRichTextBodyNode(record);

  walkBodyNodes(extractBodyChildren(bodyNode), {
    pageUrl: options.pageUrl,
    collector,
    seenSignedIds,
    entitiesBySgid,
  });

  const rawMarkdown = tiptapJsonToMarkdown(bodyNode, {
    pageUrl: options.pageUrl,
    entitiesBySgid,
  });

  const markdown = rawMarkdown
    ? tiptapJsonToMarkdown(bodyNode, {
        title: options.title,
        pageUrl: options.pageUrl,
        entitiesBySgid,
      })
    : "";

  return withEmbeddedVideoMarkdown(
    collector.build(markdown),
    options.embeddedVideo,
    options.title,
  );
}

function collectDomImage(
  image: {
    readonly url: string;
    readonly alt?: string;
    readonly filename?: string;
  },
  pageUrl: string,
  collector: DocumentCollector,
): void {
  const resolved = resolveSafeUrl(image.url, pageUrl);

  if (!resolved) {
    return;
  }

  const directBlob = activeStorageBlobUrl(resolved);
  const url = directBlob || resolved;

  const fallbackUrl =
    directBlob && directBlob !== resolved ? resolved : undefined;

  const filename =
    basenameFromString(image.filename ?? "") ||
    filenameFromUrl(url, "image.png");

  collector.addImage(
    {
      kind: "image",
      url,
      ...(fallbackUrl ? { fallbackUrl } : {}),
      filename,
    },
    [resolved],
  );
}

/**
 * Extracts item Markdown and documents from DOM-scraped HTML, `<img>` entries,
 * and `<a>` links as a fallback when structured rich-text JSON is unavailable.
 */
export function extractTopicCompanionDocumentsFromLinksAndHtml(input: {
  readonly title?: string;
  readonly pageUrl: string;
  readonly html: string;
  readonly images?: readonly {
    readonly url: string;
    readonly alt?: string;
    readonly filename?: string;
  }[];
  readonly files?: readonly {
    readonly url: string;
    readonly filename?: string;
    readonly contentType?: string;
  }[];
  readonly links?: readonly { readonly url: string; readonly text?: string }[];
  readonly embeddedVideo?: EmbeddedVideoLink | null;
}): TopicCompanionDocuments {
  const collector = createDocumentCollector();

  for (const image of input.images ?? []) {
    collectDomImage(image, input.pageUrl, collector);
  }

  collectAttachments(
    input.files ?? [],
    input.pageUrl,
    collector,
    new Set<string>(),
  );

  for (const link of input.links ?? []) {
    collector.addLink(link.url, link.text ?? "", input.pageUrl);
  }

  const rawMarkdown = htmlBodyToMarkdown(input.html, {
    pageUrl: input.pageUrl,
  });

  const markdown = rawMarkdown
    ? htmlBodyToMarkdown(input.html, {
        title: input.title,
        pageUrl: input.pageUrl,
      })
    : "";

  return withEmbeddedVideoMarkdown(
    collector.build(markdown),
    input.embeddedVideo,
    input.title,
  );
}
