import { collectCssUrlTokens } from "../lib/materials/css-url-tokens.ts";

export function collectSlideCssUrlTokens(
  filteredCss: string,
  baseUrl: string,
): ReadonlyMap<string, readonly string[]> {
  const tokensByUrl = new Map<string, string[]>();

  for (const { raw, token } of collectCssUrlTokens(filteredCss)) {
    const normalizedRaw = raw.trim();

    if (
      !normalizedRaw ||
      normalizedRaw.startsWith("data:") ||
      normalizedRaw.startsWith("#")
    ) {
      continue;
    }

    const url = new URL(normalizedRaw, baseUrl).href;
    const tokens = tokensByUrl.get(url);

    if (tokens) {
      tokens.push(token);
      continue;
    }

    tokensByUrl.set(url, [token]);
  }

  return tokensByUrl;
}

/** Rewrites URL tokens in one pass, leaving unavailable assets unchanged. */
export function replaceSlideCssUrls(
  cssText: string,
  baseUrl: string,
  dataUrls: ReadonlyMap<string, string>,
): string {
  const parts: string[] = [];
  const position = { cursor: 0 };

  for (const { raw, token, end } of collectCssUrlTokens(cssText)) {
    const normalized = raw.trim();

    if (
      !normalized ||
      normalized.startsWith("data:") ||
      normalized.startsWith("#")
    ) {
      continue;
    }

    const dataUrl = dataUrls.get(new URL(normalized, baseUrl).href);

    if (!dataUrl) {
      continue;
    }

    parts.push(
      cssText.slice(position.cursor, end - token.length),
      `url("${dataUrl}")`,
    );

    position.cursor = end;
  }

  parts.push(cssText.slice(position.cursor));

  return parts.join("");
}
