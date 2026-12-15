import { removeHtmlTags } from "../shared/text-normalization.ts";

const LANGUAGE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  pt: "Portuguese",
  "pt-br": "Portuguese (Brazil)",
  en: "English",
  "en-us": "English (US)",
  es: "Spanish",
  fr: "French",
  de: "German",
});

const LANGUAGE_CODE_LENGTH = 2;
const REGION_CODE_START = 3;
const REGION_CODE_END = 5;

function languageLabel(code: string): string {
  const languageTag = code.toLowerCase().replace("_", "-");

  return LANGUAGE_LABELS[languageTag] || code;
}

/**
 * Infers a human language only after two or more language-specific signals.
 * This accepts UUID-named WebVTT tracks without adding unidentified tracks.
 */
export function languageInText(text: string): string {
  const declared = declaredLanguage(text);

  if (declared) {
    return languageLabel(declared);
  }

  const withoutHeader = text.replace(/^WEBVTT[^\n]*\n?/i, "");

  const words = ` ${removeHtmlTags(withoutHeader)
    .replace(/\d{1,2}:\d{2}(?::\d{2})?[\d:.,\s-]*-->.*/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()} `;

  const signals = Object.freeze({
    Portuguese: Object.freeze([
      " não ",
      " você ",
      " uma ",
      " também ",
      " então ",
      " gente ",
      " como ",
      " empresa ",
      " aula ",
      " à ",
      " para ",
      " com ",
      " que ",
      " isso ",
      " aqui ",
      " mais ",
      " muito ",
      " fazer ",
      " são ",
      " está ",
      " desenvolvimento ",
      " projeto ",
      " código ",
      " introdução ",
      " arquitetura ",
      " prática ",
      " módulo ",
    ]),
    English: Object.freeze([
      " the ",
      " and ",
      " you ",
      " with ",
      " this ",
      " that ",
      " what ",
      " are ",
      " from ",
      " have ",
      " they ",
      " your ",
      " about ",
    ]),
    Spanish: Object.freeze([
      " una ",
      " está ",
      " también ",
      " gracias ",
      " nosotros ",
      " ustedes ",
      " pero ",
      " porque ",
      " hola ",
    ]),
    French: Object.freeze([
      " vous ",
      " avec ",
      " une ",
      " est ",
      " merci ",
      " nous ",
      " dans ",
      " pour ",
    ]),
    German: Object.freeze([
      " und ",
      " die ",
      " der ",
      " das ",
      " ist ",
      " mit ",
      " nicht ",
      " wir ",
    ]),
  });

  const best = Object.entries(signals)
    .map(([language, matches]) => ({
      language,
      score: matches.reduce(
        (total, match) => total + (words.split(match).length - 1),
        0,
      ),
    }))
    .sort((left, right) => right.score - left.score)[0];

  return best && best.score >= 2 ? best.language : "";
}

function declaredLanguage(text: string): string | null {
  for (const line of text.split("\n")) {
    const language = declaredLanguageInLine(line);

    if (language) {
      return language;
    }
  }

  return null;
}

function declaredLanguageInLine(line: string): string | null {
  const trimmedLine = line.trimStart();

  const separatorIndex = Math.min(
    ...[trimmedLine.indexOf(":"), trimmedLine.indexOf("=")].filter(
      (index) => index >= 0,
    ),
  );

  if (!Number.isFinite(separatorIndex)) {
    return null;
  }

  const label = trimmedLine.slice(0, separatorIndex).trim().toLowerCase();

  if (label !== "language" && label !== "lang") {
    return null;
  }

  const value = trimmedLine.slice(separatorIndex + 1).trimStart();
  const languageCode = value.slice(0, LANGUAGE_CODE_LENGTH).toLowerCase();

  if (!isAsciiLanguageCode(languageCode)) {
    return null;
  }

  const regionSeparator = value[LANGUAGE_CODE_LENGTH];
  const regionCode = value.slice(REGION_CODE_START, REGION_CODE_END);

  if (
    (regionSeparator === "-" || regionSeparator === "_") &&
    isAsciiLanguageCode(regionCode.toLowerCase())
  ) {
    return `${languageCode}${regionSeparator}${regionCode}`;
  }

  return languageCode;
}

function isAsciiLanguageCode(value: string): boolean {
  return /^[a-z]{2}$/u.test(value);
}
