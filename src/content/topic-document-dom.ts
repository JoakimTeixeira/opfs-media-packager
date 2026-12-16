import {
  countTopicCompanionDocuments,
  extractTopicCompanionDocumentsFromLinksAndHtml,
  formatQuizMarkdown,
  isExcalidrawUrl,
  isSlidesDeckUrl,
  normalizeEmbeddedVideoUrl,
  type EmbeddedVideoLink,
  type QuizQuestionInput,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import type {
  DomTopicLinkInput,
  createTopicFileDomService,
} from "./topic-file-dom.ts";
import { cleanText } from "./topic-outline-dom.ts";
import { createTopicDocumentDomCollectionHelpers } from "./topic-document-dom-collection.ts";

type TopicFileDomService = ReturnType<typeof createTopicFileDomService>;

interface TopicDocumentDomDependencies {
  readonly fileService: TopicFileDomService;
  readonly activeTopicDialogRoot: () => Element | null;
  readonly activeTopicRoot: () => Element | null;
  readonly currentPageHeading: () => string;
  readonly findTopicCommentsBoundary: (root: Element) => Element | null;
  readonly isOutsideTopicBody: (
    element: Element,
    boundary: Element | null,
  ) => boolean;
  readonly pageUrl: () => string;
}

function quizGroupStatement(group: Element): string {
  const ariaLabel = cleanText(group.getAttribute("aria-label") || "");

  if (ariaLabel) {
    return ariaLabel;
  }

  const labelledById = cleanText(group.getAttribute("aria-labelledby") || "");

  if (labelledById) {
    const labelElement = document.getElementById(labelledById);
    const labelText = cleanText(labelElement?.textContent || "");

    if (labelText) {
      return labelText;
    }
  }

  const innerPrompt = cleanText(
    group.querySelector("legend, h3, h4, p")?.textContent || "",
  );

  if (innerPrompt) {
    return innerPrompt;
  }

  return cleanText(group.previousElementSibling?.textContent || "");
}

function combinedDocumentMarkdown(
  baseMarkdown: string,
  quizMarkdown: string,
): string {
  if (!quizMarkdown) {
    return baseMarkdown;
  }

  return baseMarkdown.trim()
    ? `${baseMarkdown.trimEnd()}\n\n${quizMarkdown}`
    : quizMarkdown;
}

export function createTopicDocumentDomService(
  dependencies: TopicDocumentDomDependencies,
) {
  const {
    fileService,
    activeTopicDialogRoot,
    activeTopicRoot,
    currentPageHeading,
    findTopicCommentsBoundary,
    isOutsideTopicBody,
    pageUrl,
  } = dependencies;

  const { resolveDomElementUrl } = fileService;

  function classifyDomIframe(
    iframe: Element,
    links: DomTopicLinkInput[],
    seenSrc: Set<string>,
  ): EmbeddedVideoLink | null {
    const src = resolveDomElementUrl(iframe.getAttribute("src") || "");

    if (!src || seenSrc.has(src)) {
      return null;
    }

    seenSrc.add(src);
    const title = cleanText(iframe.getAttribute("title") || "");

    if (isExcalidrawUrl(src)) {
      links.push({ url: src, text: title || "Excalidraw diagram" });

      return null;
    }

    if (isSlidesDeckUrl(src, title)) {
      links.push({ url: src, text: title || "Slides" });

      return null;
    }

    const normalized = normalizeEmbeddedVideoUrl(src, pageUrl());

    if (
      !normalized ||
      !/(?:^|\.)(?:youtube\.com|youtu\.be)$/i.test(new URL(normalized).hostname)
    ) {
      return null;
    }

    return Object.freeze({
      url: normalized,
      ...(title ? { title } : {}),
    });
  }

  function collectDomTopicIframes(
    roots: readonly Element[],
    commentsBoundary: Element | null,
    links: DomTopicLinkInput[],
  ): EmbeddedVideoLink | null {
    const seenSrc = new Set<string>();

    const holder: { embeddedVideo: EmbeddedVideoLink | null } = {
      embeddedVideo: null,
    };

    for (const scope of roots) {
      for (const iframe of scope.querySelectorAll("iframe[src]")) {
        if (isOutsideTopicBody(iframe, commentsBoundary)) {
          continue;
        }

        const candidate = classifyDomIframe(iframe, links, seenSrc);

        if (candidate && !holder.embeddedVideo) {
          holder.embeddedVideo = candidate;
        }
      }
    }

    return holder.embeddedVideo;
  }

  function findTopicEditorRoot(
    dialogRoot: Element | null,
    containerRoot: Element | null,
    commentsBoundary: Element | null,
  ): Element | null {
    const scope = containerRoot || document;

    const matched = scope.querySelector(
      '[data-testid="tip-tap-editor-content"] [data-circle="rich-text-content"], [data-testid="tip-tap-editor-content"], [data-circle="event-body"], [data-testid="post-body"], article .ProseMirror, main .ProseMirror, dialog .ProseMirror, [role="dialog"] .ProseMirror, .trix-content',
    );

    if (matched) {
      return matched;
    }

    if (!dialogRoot) {
      return null;
    }

    return (
      [...dialogRoot.querySelectorAll('[role="textbox"]')].find(
        (box) =>
          box.getAttribute("contenteditable") !== "true" &&
          !isOutsideTopicBody(box, commentsBoundary),
      ) || null
    );
  }

  function extractDomQuizMarkdown(
    root: Element,
    commentsBoundary: Element | null,
    title: string,
  ): string {
    const questions: QuizQuestionInput[] = [];

    for (const group of root.querySelectorAll('[role="radiogroup"]')) {
      if (isOutsideTopicBody(group, commentsBoundary)) {
        continue;
      }

      const statement = quizGroupStatement(group);

      if (!statement) {
        continue;
      }

      const options: string[] = [];
      const seenOptions = new Set<string>();

      for (const optionNode of group.querySelectorAll(
        '[role="radio"], label',
      )) {
        const optionText = cleanText(optionNode.textContent || "");

        if (
          !optionText ||
          optionText === statement ||
          seenOptions.has(optionText)
        ) {
          continue;
        }

        seenOptions.add(optionText);
        options.push(optionText);
      }

      questions.push(
        Object.freeze({ statement, options: Object.freeze(options) }),
      );
    }

    return formatQuizMarkdown({ title, questions });
  }

  const {
    findTopicDocumentDomRoots,
    collectTopicDocumentDomResources,
    hasTopicDocumentDomContent,
  } = createTopicDocumentDomCollectionHelpers({
    fileService,
    activeTopicDialogRoot,
    findTopicCommentsBoundary,
    isOutsideTopicBody,
    findTopicEditorRoot,
    collectDomTopicIframes,
    extractDomQuizMarkdown,
  });

  function extractTopicCompanionDocumentsFromDom(): TopicCompanionDocuments | null {
    const roots = findTopicDocumentDomRoots();

    if (!roots) {
      return null;
    }

    const pageTitle = currentPageHeading();
    const resources = collectTopicDocumentDomResources(roots, pageTitle);

    if (!hasTopicDocumentDomContent(roots, resources)) {
      return null;
    }

    const documents = extractTopicCompanionDocumentsFromLinksAndHtml({
      title: pageTitle,
      pageUrl: location.href,
      html: roots.editorRoot ? roots.editorRoot.innerHTML : "",
      images: resources.images,
      files: resources.files,
      links: resources.links,
      embeddedVideo: resources.embeddedVideo,
    });

    const combinedMarkdown = combinedDocumentMarkdown(
      documents.markdown,
      resources.quizMarkdown,
    );

    const enrichedDocuments =
      combinedMarkdown === documents.markdown
        ? documents
        : Object.freeze({ ...documents, markdown: combinedMarkdown });

    return countTopicCompanionDocuments(enrichedDocuments)
      ? enrichedDocuments
      : null;
  }

  function collectDomDirectVideoUrl(): string {
    const root = activeTopicRoot();

    if (!root) {
      return "";
    }

    const commentsBoundary = findTopicCommentsBoundary(root);

    const elements = root.querySelectorAll(
      "media-theme[downloadurl], video source[src], video[src]",
    );

    for (const element of elements) {
      if (isOutsideTopicBody(element, commentsBoundary)) {
        continue;
      }

      const rawAttr = element.matches("media-theme")
        ? element.getAttribute("downloadurl") || ""
        : element.getAttribute("src") || "";

      const url = resolveDomElementUrl(rawAttr);

      if (url && isDirectVideoUrl(url)) {
        return url;
      }
    }

    return "";
  }

  /**
   * Inspects the active item body (<main> or open modal dialog) for a link,
   * embed iframe, or clickable internal post card pointing to another video
   * when the item itself has no native HLS player.
   */

  return Object.freeze({
    collectDomDirectVideoUrl,
    extractTopicCompanionDocumentsFromDom,
  });
}
