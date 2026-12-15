interface CssUrlToken {
  readonly raw: string;
  readonly token: string;
  readonly end: number;
}

export function collectCssUrlTokens(cssText: string): readonly CssUrlToken[] {
  const result = [...cssText.matchAll(/url\(/g)].reduce(
    (state, start) => {
      const startIndex = start.index;

      if (startIndex < state.cursor) {
        return state;
      }

      const token = readCssUrlToken(cssText, startIndex);

      if (!token) {
        return state;
      }

      state.tokens.push(token);
      state.cursor = token.end;

      return state;
    },
    { cursor: 0, tokens: [] as CssUrlToken[] },
  );

  return result.tokens;
}

function readCssUrlToken(cssText: string, start: number): CssUrlToken | null {
  const contentStart =
    start + 4 + leadingWhitespaceLength(cssText.slice(start + 4));

  const quote = ["'", '"'].includes(cssText[contentStart])
    ? cssText[contentStart]
    : "";

  const rawStart = quote ? contentStart + 1 : contentStart;

  const rawEnd = firstCssDelimiter(cssText, rawStart);

  if (rawEnd <= rawStart) {
    return null;
  }

  if (quote && cssText[rawEnd] !== quote) {
    return null;
  }

  if (!quote && cssText[rawEnd] !== ")") {
    return null;
  }

  const raw = cssText.slice(rawStart, rawEnd);
  const closeStart = quote ? rawEnd + 1 : rawEnd;

  const closeEnd =
    closeStart + leadingWhitespaceLength(cssText.slice(closeStart));

  if (cssText[closeEnd] !== ")") {
    return null;
  }

  const end = closeEnd + 1;

  return { raw, token: cssText.slice(start, end), end };
}

function leadingWhitespaceLength(value: string): number {
  return value.length - value.trimStart().length;
}

function firstCssDelimiter(cssText: string, start: number): number {
  const delimiters = [")", "'", '"']
    .map((delimiter) => cssText.indexOf(delimiter, start))
    .filter((index) => index >= 0);

  return delimiters.length ? Math.min(...delimiters) : -1;
}
