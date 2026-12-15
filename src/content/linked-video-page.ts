import type { LinkedVideoCandidate, LinkedVideoResult } from "./types.ts";
import { dataAttributeValue } from "../lib/shared/dom.ts";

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

export function findLinkedVideoInRoot(
  root: Element | null,
  commentsBoundary: Element | null,
  pageUrl: string,
  dependencies: LinkedVideoPageDependencies,
): LinkedVideoResult {
  if (!root) {
    return { ok: false };
  }

  for (const iframe of root.querySelectorAll("iframe[src]")) {
    if (dependencies.isOutsideTopicBody(iframe, commentsBoundary)) {
      continue;
    }

    const source = iframe.getAttribute("src") || "";

    if (dependencies.scorePageLinkedVideoUrl(source) >= 30) {
      return { ok: true, url: new URL(source, pageUrl).href };
    }
  }

  const bestLink = [...root.querySelectorAll("a[href], [data-href]")]
    .filter(
      (anchor) => !dependencies.isOutsideTopicBody(anchor, commentsBoundary),
    )
    .map((anchor): LinkedVideoCandidate | null => {
      const raw =
        anchor.getAttribute("href") || dataAttributeValue(anchor, "href") || "";

      const baseScore = dependencies.scorePageLinkedVideoUrl(raw);

      if (baseScore <= 0) {
        return null;
      }

      const text = dependencies.cleanText(
        dependencies.elementTextLines(anchor).join(" "),
      );

      const bonus =
        /\b(?:aula|v[ií]deo|meetup|live|workshop|assistir|watch|lesson)\b/i.test(
          text,
        )
          ? 10
          : 0;

      const title =
        text.length >= 6 &&
        !/^(?:https?:\/\/|clique|acesse|assistir|ver|aqui|link)/i.test(text)
          ? text
          : "";

      try {
        return Object.freeze({
          url: new URL(raw, pageUrl).href,
          score: baseScore + bonus,
          title,
        });
      } catch {
        return null;
      }
    })
    .filter(
      (candidate): candidate is LinkedVideoCandidate => candidate !== null,
    )
    .sort((left, right) => right.score - left.score)[0];

  if (bestLink) {
    return { ok: true, url: bestLink.url, title: bestLink.title };
  }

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
      text.length > 220 ||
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

  return { ok: false };
}
