const MAX_WINDOWS_1252_BYTE = 0xff;

const WINDOWS_1252_EURO_SIGN_BYTE = 0x80;
const WINDOWS_1252_SINGLE_LOW_QUOTATION_MARK_BYTE = 0x82;
const WINDOWS_1252_FLORIN_SIGN_BYTE = 0x83;
const WINDOWS_1252_DOUBLE_LOW_QUOTATION_MARK_BYTE = 0x84;
const WINDOWS_1252_HORIZONTAL_ELLIPSIS_BYTE = 0x85;
const WINDOWS_1252_DAGGER_BYTE = 0x86;
const WINDOWS_1252_DOUBLE_DAGGER_BYTE = 0x87;
const WINDOWS_1252_MODIFIER_CIRCUMFLEX_ACCENT_BYTE = 0x88;
const WINDOWS_1252_PER_MILLE_SIGN_BYTE = 0x89;
const WINDOWS_1252_CAPITAL_S_WITH_CARON_BYTE = 0x8a;
const WINDOWS_1252_SINGLE_LEFT_ANGLE_QUOTATION_MARK_BYTE = 0x8b;
const WINDOWS_1252_CAPITAL_LIGATURE_OE_BYTE = 0x8c;
const WINDOWS_1252_CAPITAL_Z_WITH_CARON_BYTE = 0x8e;
const WINDOWS_1252_LEFT_SINGLE_QUOTATION_MARK_BYTE = 0x91;
const WINDOWS_1252_RIGHT_SINGLE_QUOTATION_MARK_BYTE = 0x92;
const WINDOWS_1252_LEFT_DOUBLE_QUOTATION_MARK_BYTE = 0x93;
const WINDOWS_1252_RIGHT_DOUBLE_QUOTATION_MARK_BYTE = 0x94;
const WINDOWS_1252_BULLET_BYTE = 0x95;
const WINDOWS_1252_EN_DASH_BYTE = 0x96;
const WINDOWS_1252_EM_DASH_BYTE = 0x97;
const WINDOWS_1252_SMALL_TILDE_BYTE = 0x98;
const WINDOWS_1252_TRADEMARK_SIGN_BYTE = 0x99;
const WINDOWS_1252_SMALL_S_WITH_CARON_BYTE = 0x9a;
const WINDOWS_1252_SINGLE_RIGHT_ANGLE_QUOTATION_MARK_BYTE = 0x9b;
const WINDOWS_1252_SMALL_LIGATURE_OE_BYTE = 0x9c;
const WINDOWS_1252_SMALL_Z_WITH_CARON_BYTE = 0x9e;
const WINDOWS_1252_CAPITAL_Y_WITH_DIAERESIS_BYTE = 0x9f;

const WINDOWS_1252_EXTRA = new Map<string, number>([
  ["\u20AC", WINDOWS_1252_EURO_SIGN_BYTE],
  ["\u201A", WINDOWS_1252_SINGLE_LOW_QUOTATION_MARK_BYTE],
  ["\u0192", WINDOWS_1252_FLORIN_SIGN_BYTE],
  ["\u201E", WINDOWS_1252_DOUBLE_LOW_QUOTATION_MARK_BYTE],
  ["\u2026", WINDOWS_1252_HORIZONTAL_ELLIPSIS_BYTE],
  ["\u2020", WINDOWS_1252_DAGGER_BYTE],
  ["\u2021", WINDOWS_1252_DOUBLE_DAGGER_BYTE],
  ["\u02C6", WINDOWS_1252_MODIFIER_CIRCUMFLEX_ACCENT_BYTE],
  ["\u2030", WINDOWS_1252_PER_MILLE_SIGN_BYTE],
  ["\u0160", WINDOWS_1252_CAPITAL_S_WITH_CARON_BYTE],
  ["\u2039", WINDOWS_1252_SINGLE_LEFT_ANGLE_QUOTATION_MARK_BYTE],
  ["\u0152", WINDOWS_1252_CAPITAL_LIGATURE_OE_BYTE],
  ["\u017D", WINDOWS_1252_CAPITAL_Z_WITH_CARON_BYTE],
  ["\u2018", WINDOWS_1252_LEFT_SINGLE_QUOTATION_MARK_BYTE],
  ["\u2019", WINDOWS_1252_RIGHT_SINGLE_QUOTATION_MARK_BYTE],
  ["\u201C", WINDOWS_1252_LEFT_DOUBLE_QUOTATION_MARK_BYTE],
  ["\u201D", WINDOWS_1252_RIGHT_DOUBLE_QUOTATION_MARK_BYTE],
  ["\u2022", WINDOWS_1252_BULLET_BYTE],
  ["\u2013", WINDOWS_1252_EN_DASH_BYTE],
  ["\u2014", WINDOWS_1252_EM_DASH_BYTE],
  ["\u02DC", WINDOWS_1252_SMALL_TILDE_BYTE],
  ["\u2122", WINDOWS_1252_TRADEMARK_SIGN_BYTE],
  ["\u0161", WINDOWS_1252_SMALL_S_WITH_CARON_BYTE],
  ["\u203A", WINDOWS_1252_SINGLE_RIGHT_ANGLE_QUOTATION_MARK_BYTE],
  ["\u0153", WINDOWS_1252_SMALL_LIGATURE_OE_BYTE],
  ["\u017E", WINDOWS_1252_SMALL_Z_WITH_CARON_BYTE],
  ["\u0178", WINDOWS_1252_CAPITAL_Y_WITH_DIAERESIS_BYTE],
]);

const CONTINUATION_BYTE_CHARS =
  "\u0080-\u00BF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178";

const MOJIBAKE_MARKER_PATTERN = new RegExp(
  `(?:[ÃÂ][${CONTINUATION_BYTE_CHARS}]|â(?:€[${CONTINUATION_BYTE_CHARS}]|‚¬|[\u0080-\u00BF][${CONTINUATION_BYTE_CHARS}])|ï»¿)`,
  "g",
);

const LENIENT_UTF8_DECODER = new TextDecoder("utf-8");

const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function windows1252ByteForCharacter(char: string): number | null {
  const mapped = WINDOWS_1252_EXTRA.get(char);

  if (mapped !== undefined) {
    return mapped;
  }

  const code = char.codePointAt(0);

  return code !== undefined && code <= MAX_WINDOWS_1252_BYTE ? code : null;
}

function toWindows1252Bytes(text: string): Uint8Array | null {
  const bytes: number[] = [];

  for (const char of text) {
    const byte = windows1252ByteForCharacter(char);

    if (byte === null) {
      return null;
    }

    bytes.push(byte);
  }

  return Uint8Array.from(bytes);
}

function decodeStrictUtf8(bytes: Uint8Array): string | null {
  try {
    return STRICT_UTF8_DECODER.decode(bytes);
  } catch {
    return null;
  }
}

function countMojibakeMarkers(text: string): number {
  return Array.from(text.matchAll(MOJIBAKE_MARKER_PATTERN)).length;
}

function repairLine(line: string): string {
  const originalMarkerCount = countMojibakeMarkers(line);

  if (originalMarkerCount === 0) {
    return line;
  }

  const bytes = toWindows1252Bytes(line);

  if (!bytes) {
    return line;
  }

  const decodedLine = decodeStrictUtf8(bytes);

  if (
    decodedLine === null ||
    decodedLine.includes("\uFFFD") ||
    countMojibakeMarkers(decodedLine) >= originalMarkerCount
  ) {
    return line;
  }

  return decodedLine;
}

/**
 * Repairs UTF-8 text that was decoded as Windows-1252/Latin-1 and re-encoded
 * as UTF-8, while leaving clean UTF-8 lines, CRLF separators, and lines with
 * non-Windows-1252 characters intact.
 */
export function repairDoubleEncodedUtf8(text: string): string {
  return text
    .split(/(\r?\n)/)
    .map(repairLine)
    .join("");
}

/**
 * Decodes subtitle bytes as UTF-8, strips any leading BOM, and repairs
 * double-encoded Windows-1252 mojibake.
 */
export function decodeSubtitleBytes(bytes: Uint8Array): string {
  const decoded = LENIENT_UTF8_DECODER.decode(bytes).replace(/^\uFEFF/, "");

  return repairDoubleEncodedUtf8(decoded).replace(/^\uFEFF/, "");
}
