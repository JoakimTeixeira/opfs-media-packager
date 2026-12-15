import { collectCssUrlTokens } from "../lib/materials/css-url-tokens.ts";

export function collectSlideCssUrlTokens(
  filteredCss: string,
  baseUrl: string,
): ReadonlyMap<string, readonly string[]> {
  const resolvedTokens = collectCssUrlTokens(filteredCss).flatMap(
    ({ raw, token }) => {
      const normalizedRaw = raw.trim();

      if (
        !normalizedRaw ||
        normalizedRaw.startsWith("data:") ||
        normalizedRaw.startsWith("#")
      ) {
        return [];
      }

      return [{ url: new URL(normalizedRaw, baseUrl).href, token }];
    },
  );

  const resolvedUrls = new Set(resolvedTokens.map(({ url }) => url));

  return new Map(
    [...resolvedUrls].map((url) => [
      url,
      resolvedTokens
        .filter((resolvedToken) => resolvedToken.url === url)
        .map(({ token }) => token),
    ]),
  );
}
