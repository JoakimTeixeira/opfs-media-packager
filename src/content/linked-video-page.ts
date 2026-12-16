import type { LinkedVideoCandidate, LinkedVideoResult } from "./types.ts";
import { dataAttributeValue } from "../lib/shared/dom.ts";

const LINKED_VIDEO_IFRAME_SCORE_THRESHOLD = 30;
const LINKED_VIDEO_CONTEXT_SCORE_BONUS = 10;
const MIN_LINKED_VIDEO_TITLE_LENGTH = 6;
const MAX_ACTION_BUTTON_TEXT_LENGTH = 220;

interface LinkedVideoPageDependencies {
  readonly actionButtonPattern: RegExp;
  readonly cleanText: (value: string) => string;
  readonly elementTextLines: (element: Element) => string[];
  readonly isOutsideTopicBody: (
    element: Element,
    commentsBoundary: Element | null,
  ) => boolean;
  readonly scorePageLinkedVideoUrl: (url: string) => number;
}

function linkedVideoCandidateFromAnchor(
  anchor: Element,
  pageUrl: string,
  dependencies: LinkedVideoPageDependencies,
): LinkedVideoCandidate | null {
  const raw =
    anchor.getAttribute("href") || dataAttributeValue(anchor, "href") || "";

  const score = dependencies.scorePageLinkedVideoUrl(raw);

  if (score <= 0) {
    return null;
  }

  const text = dependencies.cleanText(
    dependencies.elementTextLines(anchor).join(" "),
  );

  const contextualBonus =
    /\b(?:aula|v[ií]deo|meetup|live|workshop|assistir|watch|lesson)\b/i.test(
      text,
    )
      ? LINKED_VIDEO_CONTEXT_SCORE_BONUS
      : 0;

  const title =
    text.length >= MIN_LINKED_VIDEO_TITLE_LENGTH &&
    !/^(?:https?:\/\/|clique|acesse|assistir|ver|aqui|link)/i.test(text)
      ? text
      : "";

  try {
    return Object.freeze({
      url: new URL(raw, pageUrl).href,
      score: score + contextualBonus,
      title,
    });
  } catch {
    return null;
  }
}

function linkedVideoIframeUrl(
  root: Element,
  commentsBoundary: Element | null,
  pageUrl: string,
  dependencies: LinkedVideoPageDependencies,
): string {
  for (const iframe of root.querySelectorAll("iframe[src]")) {
    if (dependencies.isOutsideTopicBody(iframe, commentsBoundary)) {
      continue;
    }

    const source = iframe.getAttribute("src") || "";

    if (
      dependencies.scorePageLinkedVideoUrl(source) >=
      LINKED_VIDEO_IFRAME_SCORE_THRESHOLD
    ) {
      return new URL(source, pageUrl).href;
    }
  }

  return "";
}

function bestLinkedVideoAnchor(
  root: Element,
  commentsBoundary: Element | null,
  pageUrl: string,
  dependencies: LinkedVideoPageDependencies,
): LinkedVideoCandidate | undefined {
  return [...root.querySelectorAll("a[href], [data-href]")]
    .filter(
      (anchor) => !dependencies.isOutsideTopicBody(anchor, commentsBoundary),
    )
    .map((anchor) =>
      linkedVideoCandidateFromAnchor(anchor, pageUrl, dependencies),
    )
    .filter(
      (candidate): candidate is LinkedVideoCandidate => candidate !== null,
    )
    .sort((left, right) => right.score - left.score)[0];
}

function clickLinkedVideoButton(
  root: Element,
  commentsBoundary: Element | null,
  dependencies: LinkedVideoPageDependencies,
): LinkedVideoResult | null {
  for (const button of root.querySelectorAll("button")) {
    if (
      dependencies.isOutsideTopicBody(button, commentsBoundary) ||
      button.closest("[aria-label*='video' i], [aria-label*='player' i]")
    ) {
      continue;
    }

    const text = dependencies.cleanText(
      dependencies.elementTextLines(button).join(" "),
    );

    if (
      !text ||
      text.length > MAX_ACTION_BUTTON_TEXT_LENGTH ||
      dependencies.actionButtonPattern.test(text) ||
      /^(?:mostrar|ocultar|ver thread|enviar|anexar|adicionar|play|pause|mute|settings|\d{1,2}:\d{2})$/i.test(
        text,
      )
    ) {
      continue;
    }

    if (
      /\b(?:aula|v[ií]deo|meetup|live|workshop|grava[cç][aã]o|assistir|watch|lesson|skills)\b/i.test(
        text,
      ) &&
      button instanceof HTMLElement
    ) {
      button.click();

      return { ok: true, clicked: true, title: text };
    }
  }

  return null;
}

export function findLinkedVideoInRoot(
  root: Element | null,
  commentsBoundary: Element | null,
  pageUrl: string,
  dependencies: LinkedVideoPageDependencies,
): LinkedVideoResult {
  if (!root) {
    return { ok: false };
  }

  const iframeUrl = linkedVideoIframeUrl(
    root,
    commentsBoundary,
    pageUrl,
    dependencies,
  );

  if (iframeUrl) {
    return { ok: true, url: iframeUrl };
  }

  const bestLink = bestLinkedVideoAnchor(
    root,
    commentsBoundary,
    pageUrl,
    dependencies,
  );

  if (bestLink) {
    return { ok: true, url: bestLink.url, title: bestLink.title };
  }

  const clickedButton = clickLinkedVideoButton(
    root,
    commentsBoundary,
    dependencies,
  );

  if (clickedButton) {
    return clickedButton;
  }

  return { ok: false };
}
