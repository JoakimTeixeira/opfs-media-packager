export interface VideoQualityOption {
  readonly url: string;
  readonly label: string;
  readonly audioUri?: string;
}

export interface RawSubtitleTrack {
  readonly url: string;
  readonly label: string;
  readonly language: string;
}

export interface HlsMasterMetadata {
  readonly isMaster: boolean;
  readonly qualityOptions: readonly VideoQualityOption[];
  readonly subtitles: readonly RawSubtitleTrack[];
}

const STREAM_INFORMATION_TAG_PREFIX = "#EXT-X-STREAM-INF:";
const MEDIA_TAG_PREFIX = "#EXT-X-MEDIA:";

interface AudioGroupCandidate {
  readonly uri: string;
  readonly preferenceScore: number;
}

export function parseHlsAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};

  for (const field of splitHlsFields(source)) {
    const equalsIndex = field.indexOf("=");

    if (equalsIndex < 1) {
      continue;
    }

    const key = field.slice(0, equalsIndex).trim();

    if (key.split("").every(isAttributeKeyCharacter)) {
      attributes[key] = removeBoundaryQuotes(
        field.slice(equalsIndex + 1).trim(),
      );
    }
  }

  return attributes;
}

function splitHlsFields(source: string): readonly string[] {
  const state = { insideQuotes: false, fieldCharacters: [] as string[] };
  const fields: string[] = [];

  for (const character of source) {
    if (character === '"') {
      state.insideQuotes = !state.insideQuotes;
    }

    if (character === "," && !state.insideQuotes) {
      fields.push(state.fieldCharacters.join(""));
      state.fieldCharacters = [];
      continue;
    }

    state.fieldCharacters.push(character);
  }

  fields.push(state.fieldCharacters.join(""));

  return fields;
}

function isAttributeKeyCharacter(character: string): boolean {
  return (
    isUppercaseAsciiLetter(character) ||
    isAsciiDigit(character) ||
    character === "-"
  );
}

function isUppercaseAsciiLetter(character: string): boolean {
  return character >= "A" && character <= "Z";
}

function isAsciiDigit(character: string): boolean {
  return character >= "0" && character <= "9";
}

function removeBoundaryQuotes(value: string): string {
  const withoutLeadingQuote = value.startsWith('"') ? value.slice(1) : value;

  return withoutLeadingQuote.endsWith('"')
    ? withoutLeadingQuote.slice(0, -1)
    : withoutLeadingQuote;
}

export function qualityOptionKey(option: {
  readonly label?: string;
  readonly url?: string;
}): string {
  const label = (option.label || "").trim().toLowerCase();
  const height = /^(\d{3,4}p)\b/.exec(label);

  return height ? height[1] : label || option.url || "";
}

export function sortHlsQualityOptions<T extends { readonly label: string }>(
  qualityOptions: readonly T[],
): T[] {
  return [...qualityOptions].sort(
    (left, right) =>
      Number.parseInt(right.label, 10) - Number.parseInt(left.label, 10),
  );
}

/**
 * Collects the preferred audio rendition URI per `#EXT-X-MEDIA:TYPE=AUDIO`
 * `GROUP-ID`, preferring `DEFAULT=YES`, then `AUTOSELECT=YES`, then highest
 * listed entry.
 */
export function parseHlsAudioGroups(
  lines: readonly string[],
  baseUrl: string,
): ReadonlyMap<string, string> {
  const bestByGroup = new Map<string, AudioGroupCandidate>();

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line.startsWith(MEDIA_TAG_PREFIX)) {
      continue;
    }

    const attributes = parseHlsAttributes(line.slice(MEDIA_TAG_PREFIX.length));

    if (
      attributes.TYPE !== "AUDIO" ||
      !attributes.URI ||
      !attributes["GROUP-ID"]
    ) {
      continue;
    }

    const groupId = attributes["GROUP-ID"];
    const uri = new URL(attributes.URI, baseUrl).href;

    const preferenceScore =
      (attributes.DEFAULT === "YES" ? 4 : 0) +
      (attributes.AUTOSELECT === "YES" ? 2 : 0) +
      1;

    const current = bestByGroup.get(groupId);

    if (!current || preferenceScore > current.preferenceScore) {
      bestByGroup.set(groupId, { uri, preferenceScore });
    }
  }

  return new Map(
    [...bestByGroup.entries()].map(([groupId, entry]) => [groupId, entry.uri]),
  );
}

function parseStreamInformationEntry(
  lines: readonly string[],
  index: number,
  baseUrl: string,
  audioGroups: ReadonlyMap<string, string>,
): VideoQualityOption | null {
  const attributes = parseHlsAttributes(
    lines[index].slice(STREAM_INFORMATION_TAG_PREFIX.length),
  );

  const uri = lines
    .slice(index + 1)
    .find((line) => line && !line.startsWith("#"));

  if (!uri) {
    return null;
  }

  const [width, height] = (attributes.RESOLUTION || "0x0")
    .split("x")
    .map(Number);

  const audioUri = attributes.AUDIO
    ? audioGroups.get(attributes.AUDIO)
    : undefined;

  return {
    url: new URL(uri, baseUrl).href,
    label: height
      ? `${height}p (${width}×${height})`
      : `${Math.round(Number(attributes.BANDWIDTH || 0) / 1000)} kbps`,
    ...(audioUri ? { audioUri } : {}),
  };
}

function parseSubtitleMediaEntry(
  line: string,
  baseUrl: string,
): RawSubtitleTrack | null {
  const attributes = parseHlsAttributes(line.slice(MEDIA_TAG_PREFIX.length));

  if (attributes.TYPE !== "SUBTITLES" || !attributes.URI) {
    return null;
  }

  return {
    url: new URL(attributes.URI, baseUrl).href,
    label: attributes.NAME || attributes.LANGUAGE || "Subtitle",
    language: attributes.LANGUAGE || attributes.NAME || "",
  };
}

/**
 * Parses video quality choices and declared subtitle tracks in an HLS master
 * manifest. HLS calls each quality choice a variant. The returned subtitle
 * `language` is intentionally raw so the caller can map it to the language
 * labels used by its interface.
 */
export function parseHlsMaster(
  text: string,
  baseUrl: string,
): HlsMasterMetadata {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim());

  const audioGroups = parseHlsAudioGroups(lines, baseUrl);
  const qualityOptions: VideoQualityOption[] = [];
  const subtitles: RawSubtitleTrack[] = [];

  for (const [index, line] of lines.entries()) {
    if (line.startsWith(STREAM_INFORMATION_TAG_PREFIX)) {
      const option = parseStreamInformationEntry(
        lines,
        index,
        baseUrl,
        audioGroups,
      );

      if (
        option &&
        !qualityOptions.some(
          (existing) => qualityOptionKey(existing) === qualityOptionKey(option),
        )
      ) {
        qualityOptions.push(option);
      }
    }

    if (line.startsWith(MEDIA_TAG_PREFIX)) {
      const subtitle = parseSubtitleMediaEntry(line, baseUrl);

      if (subtitle) {
        subtitles.push(subtitle);
      }
    }
  }

  return Object.freeze({
    isMaster: qualityOptions.length > 0,
    qualityOptions: Object.freeze(sortHlsQualityOptions(qualityOptions)),
    subtitles: Object.freeze([...subtitles]),
  });
}
