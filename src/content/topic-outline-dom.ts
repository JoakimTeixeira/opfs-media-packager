import type { UsableTrackTopic as TrackOutlineTopic } from "../lib/track/track-plan.ts";
import { stripTrailingDuration } from "../lib/shared/text-normalization.ts";

export function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function chapterTitle(chapter: Element): string {
  const heading = chapter.querySelector("h1, h2, h3, h4, [role=button]");

  return cleanText(heading?.textContent || "Section");
}

export function topicUrl(item: Element, currentUrl: URL): string {
  const link =
    item.closest<HTMLAnchorElement>("a[href]") ||
    item.querySelector<HTMLAnchorElement>("a[href]");

  if (link?.href) {
    return link.href;
  }

  const match = /^list-content-(\d+)$/.exec(item.id);

  if (!match) {
    return "";
  }

  const url = new URL(currentUrl.href);

  const groupId = /^chapter-(\d+)$/.exec(
    item.closest('[id^="chapter-"]')?.id || "",
  )?.[1];

  const currentChapter = url.searchParams.get("capitulo");

  // Some Track pages group Topics under sidebar chapter IDs while the URL
  // identifies the enclosing Section. Rewrite only matching route chapters.
  const hasRouteChapters =
    !/^\/courses\/[^/]+\/\d+\/\d+\/\d+\/conteudos\/?$/.test(url.pathname) ||
    !currentChapter ||
    Boolean(document.getElementById(`chapter-${currentChapter}`));

  const chapterId = hasRouteChapters ? groupId : undefined;

  if (chapterId && currentChapter && chapterId !== currentChapter) {
    url.pathname = url.pathname.replace(
      new RegExp(`/${currentChapter}(?=/conteudos(?:$|/))`),
      `/${chapterId}`,
    );
  }

  if (chapterId) {
    url.searchParams.set("capitulo", chapterId);
  }

  url.searchParams.set("conteudo", match[1]);

  return url.href;
}

function combinePatterns(...patterns: readonly RegExp[]) {
  return Object.freeze({
    test(value: string): boolean {
      return patterns.some((pattern) => pattern.test(value));
    },
  });
}

export const TOPIC_BADGE_PATTERN = combinePatterns(
  /^(?:aula|lesson|t[oó]pico|topic|teste|quiz|v[ií]deo|video)$/i,
  /^(?:sess[aã]o|session|epis[oó]dio|episode|cap[ií]tulo|chapter|encontro|workshop|palestra|talk)$/i,
  /^(?:live|conte[uú]do|content|conclu[ií]d[oa]s?|completed|em\s+andamento|in\s+progress)$/i,
);

export const TOPIC_BADGE_SUFFIX_PATTERN = combinePatterns(
  /\b(?:aula|item|t[oó]pico|topic|teste|quiz|v[ií]deo|video)\s*$/i,
  /\b(?:sess[aã]o|session|epis[oó]dio|episode|cap[ií]tulo|chapter)\s*$/i,
  /\b(?:encontro|workshop|palestra|talk|live|conclu[ií]d[oa]s?|completed)\s*$/i,
);

export const SECTION_COUNT_PATTERN = combinePatterns(
  /^\d+\s+(?:aulas?|lessons?|t[oó]picos?|topics?)$/i,
  /^\d+\s+(?:sess[oõ]es?|sess[aã]o|sessions?)$/i,
  /^\d+\s+(?:v[ií]deos?|videos?)$/i,
  /^\d+\s+(?:epis[oó]dios?|episodes?)$/i,
  /^\d+\s+(?:cap[ií]tulos?|chapters?)$/i,
  /^\d+\s+(?:encontros?|workshops?|palestras?|talks?|lives?)$/i,
  /^\d+\s+(?:m[oó]dulos?|modules?|itens?|items?)$/i,
);

export const ACTION_BUTTON_PATTERN =
  /^(?:concluir|conclu[ií]d[oa]s?|completed|marcar|desmarcar|completar|finalizar|próxim[oa]|anterior|voltar|fechar|abrir|recolher|expandir)\b/i;

export function tryParseUrl(
  value: string,
  base: string | URL = location.href,
): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

function isHiddenElement(element: Element): boolean {
  return (
    /^(SVG|SCRIPT|STYLE|NOSCRIPT)$/i.test(element.tagName) ||
    element.getAttribute("aria-hidden") === "true" ||
    /\b(?:sr-only|visually-hidden)\b/i.test(
      typeof element.className === "string" ? element.className : "",
    )
  );
}

function collectVisibleTextNodes(node: Node): string[] {
  return [...node.childNodes].flatMap((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      return (child.textContent || "")
        .split(/\r?\n/)
        .map(cleanText)
        .filter(Boolean);
    }

    if (child.nodeType !== Node.ELEMENT_NODE) {
      return [];
    }

    const childElement = child as Element;

    if (isHiddenElement(childElement) || childElement.hasAttribute("hidden")) {
      return [];
    }

    return collectVisibleTextNodes(childElement);
  });
}

export function elementTextLines(element: Element): string[] {
  const visible = collectVisibleTextNodes(element);

  if (visible.length) {
    return visible;
  }

  if (element instanceof HTMLElement && element.innerText) {
    return element.innerText.split(/\r?\n/).map(cleanText).filter(Boolean);
  }

  return [];
}

export function topicTitle(item: Element): string {
  const lines = elementTextLines(item);

  const nonDurationLines = lines.filter(
    (line) => !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(line),
  );

  const title =
    nonDurationLines.find((line) => !TOPIC_BADGE_PATTERN.test(line)) ||
    nonDurationLines[0] ||
    "Topic";

  // A duration can share a line with the title when the page uses inline text.
  return (
    cleanText(
      stripTrailingDuration(title.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s+/, "")),
    ) || "Topic"
  );
}

/**
 * Creates one track topic from a page element when it has a usable topic id
 * and destination URL.
 */
export function outlineTopic(
  item: Element,
  currentUrl: URL,
  fileTitle: string,
  folderPath: readonly string[],
): TrackOutlineTopic | null {
  const idMatch = /^list-content-(\d+)$/.exec(item.id);
  const url = topicUrl(item, currentUrl);

  if (!idMatch || !url) {
    return null;
  }

  return { id: idMatch[1], url, fileTitle, folderPath };
}

export function fallbackSectionTitle(item: Element): string {
  const list = item.parentElement;
  const previous = list?.previousElementSibling;
  const heading = previous?.querySelector("h1, h2, h3, h4, [role=button]");

  return cleanText(heading?.textContent || previous?.textContent || "Topics");
}

export function ancestorChainWithin(
  element: Element,
  boundary: Element | null,
): Element[] {
  const parent = element.parentElement;

  if (!parent || parent === boundary) {
    return [];
  }

  if (boundary && !boundary.contains(parent)) {
    return [];
  }

  return [parent, ...ancestorChainWithin(parent, boundary)];
}

function sectionHeadingFromCardHeader(sibling: Element): string {
  if (sibling.querySelectorAll("button").length > 1) {
    return "";
  }

  const lines = elementTextLines(sibling);

  if (!lines.some((line) => SECTION_COUNT_PATTERN.test(line))) {
    return "";
  }

  return (
    lines.find(
      (line) =>
        !SECTION_COUNT_PATTERN.test(line) &&
        !TOPIC_BADGE_PATTERN.test(line) &&
        isSectionHeadingText(line),
    ) || ""
  );
}

export function sidebarSectionTitle(item: Element): string {
  const sidebar = item.closest("aside, [role=complementary]");

  // Card-based sidebars group topics inside a generic card whose header
  // sibling shows the section name and a topic count.
  const cardHeading = ancestorChainWithin(item, sidebar)
    .flatMap((parent) =>
      [...parent.children].filter((sibling) => !sibling.contains(item)),
    )
    .map(sectionHeadingFromCardHeader)
    .find(Boolean);

  if (cardHeading) {
    return cardHeading;
  }

  const container = item.closest(
    "section, [role=group], [class*=section], [class*=module], [class*=accordion]",
  );

  if (container && (!sidebar || sidebar.contains(container))) {
    const heading = container.querySelector("h1, h2, h3, h4, h5, h6");
    const headingText = cleanText(heading?.textContent || "");

    if (isSectionHeadingText(headingText)) {
      return headingText;
    }

    const lineHeading = elementTextLines(container).find(
      (line) =>
        isSectionHeadingText(line) &&
        !TOPIC_BADGE_PATTERN.test(line) &&
        !TOPIC_BADGE_SUFFIX_PATTERN.test(line),
    );

    if (lineHeading) {
      return lineHeading;
    }
  }

  return "Topics";
}

export function serializedSidebarTopicUrls(current: URL): string[] {
  const serializedPage = (document.documentElement?.innerHTML || "").replaceAll(
    String.raw`\/`,
    "/",
  );

  const matches = serializedPage.matchAll(
    /\/c\/[^/?#"'<]+\/sections\/[^/?#"'<]+\/lessons\/[^/?#"'<]+/gi,
  );

  const urls = new Set<string>();

  for (const match of matches) {
    urls.add(new URL(match[0], current).href);
  }

  const topicIds = serializedPage.matchAll(
    /["'](?:lesson[_-]?id|content[_-]?id)["']\s*:\s*["']([^"']+)["']/gi,
  );

  for (const match of topicIds) {
    const path = current.pathname.replace(
      /(\/lessons\/)[^/]+/i,
      `$1${encodeURIComponent(match[1])}`,
    );

    if (path !== current.pathname) {
      urls.add(new URL(path, current).href);
    }
  }

  return [...urls];
}

export function isSectionHeadingText(value: string): boolean {
  if (!value || SECTION_COUNT_PATTERN.test(value)) {
    return false;
  }

  if (/^\d{1,2}:\d{2}$/.test(value)) {
    return false;
  }

  if (
    /^(concluir|conclu[ií]d[oa]s?|completed|marcar|desmarcar)\b/i.test(value)
  ) {
    return false;
  }

  return !/^(?:(?:aula|sess[aã]o)\s+bloqueada|(?:locked|blocked)\s+(?:lesson|session))$/i.test(
    value,
  );
}
