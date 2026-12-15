import { collectCssUrlTokens } from "../lib/materials/css-url-tokens.ts";

export function collectSlideCssUrlTokens(
  filteredCss: string,
  baseUrl: string,
): ReadonlyMap<string, readonly string[]> {
  return collectCssUrlTokens(filteredCss).reduce(
    (resolvedTokens, { raw, token }) => {
      const normalizedRaw = raw.trim();

      if (
        !normalizedRaw ||
        normalizedRaw.startsWith("data:") ||
        normalizedRaw.startsWith("#")
      ) {
        return resolvedTokens;
      }

      const resolved = new URL(normalizedRaw, baseUrl).href;
      const tokens = resolvedTokens.get(resolved) ?? [];

      tokens.push(token);
      resolvedTokens.set(resolved, tokens);

      return resolvedTokens;
    },
    new Map<string, string[]>(),
  );
}
