import { currentStackElement } from "./html-tree-stack.ts";

export interface HtmlElementNode {
  readonly kind: "element";
  readonly tag: string;
  readonly attrs: Record<string, string>;
  readonly children: HtmlChild[];
  readonly skip: boolean;
}

interface HtmlTextNode {
  readonly kind: "text";
  readonly text: string;
}

export type HtmlChild = HtmlElementNode | HtmlTextNode;

const NAMED_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
});

const HTML_COMMENT_END = "-->";
const MAX_UNICODE_CODE_POINT = 0x10ffff;
const UNICODE_SURROGATE_START = 0xd800;
const UNICODE_SURROGATE_END = 0xdfff;

const VOID_HTML_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const SKIP_HTML_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "button",
  "svg",
  "video",
  "audio",
  "media-theme",
  "media-controller",
  "hls-video",
  "mux-video",
  "iframe",
]);

function decodeNumericEntity(
  decDigits?: string,
  hexDigits?: string,
): string | null {
  const code = decDigits
    ? Number.parseInt(decDigits, 10)
    : Number.parseInt(hexDigits ?? "", 16);

  if (
    !Number.isSafeInteger(code) ||
    code <= 0 ||
    code > MAX_UNICODE_CODE_POINT
  ) {
    return null;
  }

  if (code >= UNICODE_SURROGATE_START && code <= UNICODE_SURROGATE_END) {
    return null;
  }

  return String.fromCodePoint(code);
}

function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]+));/g,
    (full, decDigits, hexDigits, named) => {
      if (named) {
        return NAMED_ENTITIES[String(named).toLowerCase()] ?? full;
      }

      return decodeNumericEntity(decDigits, hexDigits) ?? full;
    },
  );
}

function parseHtmlAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};

  const attrPattern =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

  for (const match of rawAttrs.matchAll(attrPattern)) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";

    attrs[name] = decodeHtmlEntities(rawValue);
  }

  return attrs;
}

function isSkippedElement(tag: string, attrs: Record<string, string>): boolean {
  if (SKIP_HTML_TAGS.has(tag)) {
    return true;
  }

  return attrs["data-testid"] === "editor-content-blocks-file-card";
}

function closeTagInStack(stack: HtmlElementNode[], tag: string): void {
  const matchIndex = stack.reduce(
    (found, frame, index) => (index > 0 && frame.tag === tag ? index : found),
    -1,
  );

  if (matchIndex > 0) {
    stack.splice(matchIndex);
  }
}

function handleOpeningTag(
  stack: HtmlElementNode[],
  tag: string,
  rawAttrs: string,
): void {
  const trimmedAttrs = rawAttrs.trimEnd();
  const selfClosing = trimmedAttrs.endsWith("/");
  const cleanAttrs = selfClosing ? trimmedAttrs.slice(0, -1) : trimmedAttrs;
  const attrs = parseHtmlAttributes(cleanAttrs);
  const insideSkip = stack.some((frame) => frame.skip);

  if (VOID_HTML_TAGS.has(tag) || selfClosing) {
    if (!insideSkip && (tag === "br" || tag === "hr")) {
      currentStackElement(stack).children.push({
        kind: "element",
        tag,
        attrs,
        children: [],
        skip: false,
      });
    }

    return;
  }

  if (tag === "li" && currentStackElement(stack).tag === "li") {
    stack.pop();
  }

  const skip = insideSkip || isSkippedElement(tag, attrs);

  const element: HtmlElementNode = {
    kind: "element",
    tag,
    attrs,
    children: [],
    skip,
  };

  if (!skip) {
    currentStackElement(stack).children.push(element);
  }

  stack.push(element);
}

interface HtmlTagToken {
  readonly tag: string;
  readonly closing: boolean;
  readonly rawAttrs: string;
  readonly end: number;
}

function readHtmlTag(html: string, start: number): HtmlTagToken | null {
  const state = { cursor: start + 1, quote: "" };
  const closing = html[state.cursor] === "/";

  if (closing) {
    state.cursor += 1;
  }

  const nameStart = state.cursor;

  if (!isAsciiLetter(html[state.cursor])) {
    return null;
  }

  state.cursor += 1;

  while (isHtmlTagNameCharacter(html[state.cursor])) {
    state.cursor += 1;
  }

  const tag = html.slice(nameStart, state.cursor).toLowerCase();
  const attrsStart = state.cursor;
  const tagEnd = scanHtmlTagEnd(html, state);

  return tagEnd < 0
    ? null
    : {
        tag,
        closing,
        rawAttrs: html.slice(attrsStart, tagEnd),
        end: tagEnd + 1,
      };
}

function scanHtmlTagEnd(
  html: string,
  state: { cursor: number; quote: string },
): number {
  while (state.cursor < html.length) {
    const tagEnd = advanceHtmlTagCursor(html, state);

    if (tagEnd !== null) {
      return tagEnd;
    }
  }

  return -1;
}

function advanceHtmlTagCursor(
  html: string,
  state: { cursor: number; quote: string },
): number | null {
  const character = html[state.cursor];

  if (state.quote) {
    if (character === state.quote) {
      state.quote = "";
    }

    state.cursor += 1;

    return null;
  }

  if (character === "'" || character === '"') {
    state.quote = character;
    state.cursor += 1;

    return null;
  }

  if (character === "<") {
    return -1;
  }

  if (character === ">") {
    return state.cursor;
  }

  state.cursor += 1;

  return null;
}

function isAsciiLetter(character: string | undefined): boolean {
  return isAsciiLowercaseLetter(character) || isAsciiUppercaseLetter(character);
}

function isHtmlTagNameCharacter(character: string | undefined): boolean {
  return Boolean(
    isAsciiLetter(character) ||
    isAsciiDigit(character) ||
    character === ":" ||
    character === "-",
  );
}

function isAsciiLowercaseLetter(character: string | undefined): boolean {
  return Boolean(character && character >= "a" && character <= "z");
}

function isAsciiUppercaseLetter(character: string | undefined): boolean {
  return Boolean(character && character >= "A" && character <= "Z");
}

function isAsciiDigit(character: string | undefined): boolean {
  return Boolean(character && character >= "0" && character <= "9");
}

function appendHtmlText(stack: HtmlElementNode[], rawText: string): void {
  if (!rawText || stack.some((frame) => frame.skip)) {
    return;
  }

  currentStackElement(stack).children.push({
    kind: "text",
    text: decodeHtmlEntities(rawText),
  });
}

function rawTextElementEnd(html: string, start: number, tag: string): number {
  const closingTagPattern = new RegExp(String.raw`</${tag}\s*>`, "i");
  const closingTag = closingTagPattern.exec(html.slice(start));

  return closingTag ? start + closingTag.index + closingTag[0].length : -1;
}

function parseHtmlAt(
  html: string,
  cursor: number,
  stack: HtmlElementNode[],
): number {
  if (!html.startsWith("<", cursor)) {
    const nextTag = html.indexOf("<", cursor);
    const textEnd = nextTag === -1 ? html.length : nextTag;

    appendHtmlText(stack, html.slice(cursor, textEnd));

    return textEnd;
  }

  const commentEnd = html.startsWith("<!--", cursor)
    ? html.indexOf("-->", cursor + 4)
    : -1;

  if (commentEnd !== -1) {
    return commentEnd + HTML_COMMENT_END.length;
  }

  const token = readHtmlTag(html, cursor);

  if (!token) {
    appendHtmlText(stack, "<");

    return cursor + 1;
  }

  if (token.closing) {
    closeTagInStack(stack, token.tag);

    return token.end;
  }

  handleOpeningTag(stack, token.tag, token.rawAttrs);

  if (!["script", "style", "noscript"].includes(token.tag)) {
    return token.end;
  }

  const rawCloseEnd = rawTextElementEnd(html, token.end, token.tag);

  if (rawCloseEnd <= 0) {
    return token.end;
  }

  closeTagInStack(stack, token.tag);

  return rawCloseEnd;
}

export function parseHtmlToElements(html: string): readonly HtmlChild[] {
  const root: HtmlElementNode = {
    kind: "element",
    tag: "root",
    attrs: {},
    children: [],
    skip: false,
  };

  const stack: HtmlElementNode[] = [root];

  for (const state = { cursor: 0 }; state.cursor < html.length;) {
    state.cursor = parseHtmlAt(html, state.cursor, stack);
  }

  return root.children;
}
