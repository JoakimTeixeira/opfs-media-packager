const MAX_MARKDOWN_HEADING_LEVEL = 6;
const MIN_DURATION_HOUR_DIGITS = 1;
const MAX_DURATION_HOUR_DIGITS = 2;
const MAX_DURATION_SEGMENT_COUNT = 3;

export function trimTrailingCharacters(
  value: string,
  characters: string,
  includeWhitespace = false,
): string {
  const lastRetainedIndex = value
    .split("")
    .findLastIndex(
      (character) => !shouldTrim(character, characters, includeWhitespace),
    );

  return value.slice(0, lastRetainedIndex + 1);
}

export function trimCharactersAtEdges(
  value: string,
  characters: string,
  includeWhitespace = false,
): string {
  const firstRetainedIndex = value
    .split("")
    .findIndex(
      (character) => !shouldTrim(character, characters, includeWhitespace),
    );

  if (firstRetainedIndex === -1) {
    return "";
  }

  return trimTrailingCharacters(
    value.slice(firstRetainedIndex),
    characters,
    includeWhitespace,
  );
}

export function removeHtmlTags(value: string): string {
  const state = { tagStart: null as number | null, chunkStart: 0 };
  const output: string[] = [];

  for (const [index, character] of value.split("").entries()) {
    if (state.tagStart === null && character === "<") {
      state.tagStart = index;
      continue;
    }

    if (state.tagStart !== null && character === ">") {
      output.push(
        value.slice(state.chunkStart, state.tagStart),
        index === state.tagStart + 1 ? "<>" : " ",
      );

      state.chunkStart = index + 1;
      state.tagStart = null;
    }
  }

  output.push(value.slice(state.chunkStart));

  return output.join("");
}

export function removeTrailingSiteSuffix(value: string): string {
  return trailingSiteSuffix(value)?.prefix ?? value;
}

export function trailingSiteSuffix(
  value: string,
): { readonly prefix: string; readonly suffix: string } | null {
  const pipeIndex = value.lastIndexOf("|");
  const middleDotIndex = value.lastIndexOf("·");
  const separatorIndex = Math.max(pipeIndex, middleDotIndex);

  if (separatorIndex < 1 || separatorIndex === value.length - 1) {
    return null;
  }

  const prefix = value.slice(0, separatorIndex);
  const rawSuffix = value.slice(separatorIndex + 1);

  if (
    prefix.at(-1)?.trim() !== "" ||
    rawSuffix[0]?.trim() !== "" ||
    rawSuffix.length < 2 ||
    rawSuffix.length > 60
  ) {
    return null;
  }

  return Object.freeze({
    prefix: prefix.trimEnd(),
    suffix: rawSuffix.trimStart(),
  });
}

export function stripTrailingDuration(value: string): string {
  const earliestCandidate = Math.max(0, value.length - 8);
  const latestCandidate = value.length - 4;

  const candidateStarts = Array.from(
    { length: Math.max(0, latestCandidate - earliestCandidate + 1) },
    (_unused, offset) => earliestCandidate + offset,
  );

  const candidateStart = candidateStarts.find((start) =>
    isDuration(value.slice(start)),
  );

  return candidateStart === undefined
    ? value
    : value.slice(0, candidateStart).trimEnd();
}

export function parseMarkdownHeadingLine(
  line: string,
): { readonly level: number; readonly title: string } | null {
  const firstNonMarker = line
    .split("")
    .findIndex((character) => character !== "#");

  const markerEnd = firstNonMarker === -1 ? line.length : firstNonMarker;

  if (
    markerEnd === 0 ||
    markerEnd > MAX_MARKDOWN_HEADING_LEVEL ||
    line[markerEnd]?.trim() !== ""
  ) {
    return null;
  }

  const title = trimTrailingCharacters(
    line.slice(markerEnd).trim(),
    "#",
  ).trimEnd();

  return title ? Object.freeze({ level: markerEnd, title }) : null;
}

function shouldTrim(
  character: string,
  characters: string,
  includeWhitespace: boolean,
): boolean {
  return (
    characters.includes(character) ||
    (includeWhitespace && character.trim() === "")
  );
}

function isDuration(value: string): boolean {
  const segments = value.split(":");

  const hasDurationSegmentCount =
    segments.length === 2 || segments.length === MAX_DURATION_SEGMENT_COUNT;

  if (!hasDurationSegmentCount) {
    return false;
  }

  const leadingSegment = segments[0];

  if (leadingSegment.length < MIN_DURATION_HOUR_DIGITS) {
    return false;
  }

  if (leadingSegment.length > MAX_DURATION_HOUR_DIGITS) {
    return false;
  }

  if (!isAsciiDigits(leadingSegment)) {
    return false;
  }

  return segments.slice(1).every(isTwoDigitDurationSegment);
}

function isTwoDigitDurationSegment(segment: string): boolean {
  return segment.length === 2 && isAsciiDigits(segment);
}

function isAsciiDigits(value: string): boolean {
  return [...value].every((character) => character >= "0" && character <= "9");
}
