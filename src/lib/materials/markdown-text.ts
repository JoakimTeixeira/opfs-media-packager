const MARKDOWN_SPACE_PATTERN =
  /[\v\f\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/u;

const LINE_SEPARATOR_PATTERN = /[\u2028\u2029]/u;

const COMBINING_GRAPHEME_JOINER = "\u034f";

const STRIP_MARKDOWN_CHARACTER_PATTERN =
  /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ud800-\udfff\ue000-\uf8ff\ufdd0-\ufdef\ufe00-\ufe0f\ufeff\ufffc-\uffff\u{e0100}-\u{e01ef}\u{f0000}-\u{10ffff}]/u;

const UNICODE_PLANE_MASK = 0xffff;
const NONCHARACTER_CODE_POINT_START = 0xfffe;
const TAB_CHARACTER_CODE_POINT = 0x09;

function mapMarkdownCodePoint(char: string, preserveTabs: boolean): string {
  const code = char.codePointAt(0) as number;

  if (code === TAB_CHARACTER_CODE_POINT) {
    return preserveTabs ? "\t" : " ";
  }

  if (LINE_SEPARATOR_PATTERN.test(char)) {
    return "\n";
  }

  if (MARKDOWN_SPACE_PATTERN.test(char)) {
    return " ";
  }

  if (
    (code & UNICODE_PLANE_MASK) >= NONCHARACTER_CODE_POINT_START ||
    char === COMBINING_GRAPHEME_JOINER ||
    STRIP_MARKDOWN_CHARACTER_PATTERN.test(char)
  ) {
    return "";
  }

  return char;
}

/**
 * Removes unpaired surrogates, variation selectors, invisible format/control
 * characters, replacement glyphs, and Private-Use icons from Markdown text
 * while converting exotic whitespace to standard spaces and normalizing leading
 * Private-Use bullet glyphs.
 */
export function sanitizeMarkdownText(
  raw: string,
  options?: { readonly preserveTabs?: boolean },
): string {
  const preserveTabs = options?.preserveTabs === true;

  const normalizedBullets = raw.replace(
    /(^|\r?\n)[\uE000-\uF8FF](?=\s|$)/g,
    "$1•",
  );

  return Array.from(normalizedBullets, (char) =>
    mapMarkdownCodePoint(char, preserveTabs),
  ).join("");
}
