import type { EmbeddedVideoLink } from "../lib/materials/topic-assets.ts";
import type {
  DomTopicLinkInput,
  createTopicFileDomService,
} from "./topic-file-dom.ts";

type TopicFileDomService = ReturnType<typeof createTopicFileDomService>;

interface TopicDocumentDomRoots {
  readonly containerRoot: Element | null;
  readonly editorRoot: Element | null;
  readonly primaryRoot: Element;
  readonly resolvedBoundary: Element | null;
}

interface TopicDocumentDomResources {
  readonly images: ReturnType<TopicFileDomService["collectDomTopicImages"]>;
  readonly files: ReturnType<
    TopicFileDomService["collectDomDownloadAttachments"]
  >;
  readonly links: DomTopicLinkInput[];
  readonly embeddedVideo: EmbeddedVideoLink | null;
  readonly quizMarkdown: string;
}

interface TopicDocumentDomCollectionDependencies {
  readonly fileService: TopicFileDomService;
  readonly activeTopicDialogRoot: () => Element | null;
  readonly findTopicCommentsBoundary: (root: Element) => Element | null;
  readonly isOutsideTopicBody: (
    element: Element,
    boundary: Element | null,
  ) => boolean;
  readonly findTopicEditorRoot: (
    dialogRoot: Element | null,
    containerRoot: Element | null,
    commentsBoundary: Element | null,
  ) => Element | null;
  readonly collectDomTopicIframes: (
    roots: readonly Element[],
    commentsBoundary: Element | null,
    links: DomTopicLinkInput[],
  ) => EmbeddedVideoLink | null;
  readonly extractDomQuizMarkdown: (
    root: Element,
    commentsBoundary: Element | null,
    title: string,
  ) => string;
}

function hasTopicDocumentDomContent(
  roots: TopicDocumentDomRoots,
  resources: TopicDocumentDomResources,
): boolean {
  if (roots.editorRoot) {
    return true;
  }

  if (resources.embeddedVideo) {
    return true;
  }

  if (resources.links.length > 0) {
    return true;
  }

  if (resources.files.length > 0) {
    return true;
  }

  return Boolean(resources.quizMarkdown);
}

export function createTopicDocumentDomCollectionHelpers({
  fileService,
  activeTopicDialogRoot,
  findTopicCommentsBoundary,
  isOutsideTopicBody,
  findTopicEditorRoot,
  collectDomTopicIframes,
  extractDomQuizMarkdown,
}: TopicDocumentDomCollectionDependencies) {
  const {
    collectDomActionTextAttachments,
    collectDomDownloadAttachments,
    collectDomTopicAnchors,
    collectDomTopicFileCards,
    collectDomTopicImages,
  } = fileService;

  function findTopicDocumentDomRoots(): TopicDocumentDomRoots | null {
    const dialogRoot = activeTopicDialogRoot();

    const containerRoot =
      dialogRoot || document.querySelector("main, [role=main]");

    const commentsBoundary = containerRoot
      ? findTopicCommentsBoundary(containerRoot)
      : null;

    const editorRoot = findTopicEditorRoot(
      dialogRoot,
      containerRoot,
      commentsBoundary,
    );

    const primaryRoot = editorRoot || containerRoot;

    if (!primaryRoot || isOutsideTopicBody(primaryRoot, null)) {
      return null;
    }

    return {
      containerRoot,
      editorRoot,
      primaryRoot,
      resolvedBoundary:
        commentsBoundary || findTopicCommentsBoundary(primaryRoot),
    };
  }

  function collectTopicDocumentDomResources(
    roots: TopicDocumentDomRoots,
    pageTitle: string,
  ): TopicDocumentDomResources {
    const { containerRoot, editorRoot, primaryRoot, resolvedBoundary } = roots;

    const images = editorRoot
      ? collectDomTopicImages(editorRoot, resolvedBoundary)
      : [];

    const files = collectDomDownloadAttachments(
      containerRoot || primaryRoot,
      resolvedBoundary,
    );

    const links: DomTopicLinkInput[] = [];

    if (editorRoot) {
      collectDomTopicFileCards(editorRoot, resolvedBoundary, images, links);
      collectDomTopicAnchors(editorRoot, resolvedBoundary, links);
      collectDomActionTextAttachments(editorRoot, resolvedBoundary, links);
    }

    const iframeScopes = [
      ...(editorRoot ? [editorRoot] : []),
      ...(containerRoot && containerRoot !== editorRoot ? [containerRoot] : []),
    ];

    const embeddedVideo = collectDomTopicIframes(
      iframeScopes,
      resolvedBoundary,
      links,
    );

    const quizMarkdown = extractDomQuizMarkdown(
      containerRoot || primaryRoot,
      resolvedBoundary,
      pageTitle,
    );

    return { images, files, links, embeddedVideo, quizMarkdown };
  }

  return Object.freeze({
    findTopicDocumentDomRoots,
    collectTopicDocumentDomResources,
    hasTopicDocumentDomContent,
  });
}
