interface CursorState {
  cursor: number;
}

function skipAttributeWhitespace(
  source: string,
  state: CursorState,
): void {
  while (/\s/.test(source[state.cursor] || "")) {
    state.cursor += 1;
  }
}

function readAttributeName(
  source: string,
  state: CursorState,
): string | null {
  skipAttributeWhitespace(source, state);

  if (!/[a-zA-Z_:]/.test(source[state.cursor] || "")) {
    state.cursor += 1;

    return null;
  }

  const nameStart = state.cursor;

  state.cursor += 1;

  while (/[\w.:-]/.test(source[state.cursor] || "")) {
    state.cursor += 1;
  }

  return source.slice(nameStart, state.cursor).toLowerCase();
}

function readQuotedAttributeValue(
  source: string,
  state: CursorState,
): string | null {
  const quote = source[state.cursor];

  if (quote !== "'" && quote !== '"') {
    return null;
  }

  state.cursor += 1;
  const valueStart = state.cursor;

  while (state.cursor < source.length && source[state.cursor] !== quote) {
    state.cursor += 1;
  }

  const value = source.slice(valueStart, state.cursor);

  if (state.cursor < source.length) {
    state.cursor += 1;
  }

  return value;
}

function readUnquotedAttributeValue(
  source: string,
  state: CursorState,
): string {
  const valueStart = state.cursor;

  while (
    state.cursor < source.length &&
    !/[\s"'=<>`]/.test(source[state.cursor])
  ) {
    state.cursor += 1;
  }

  return source.slice(valueStart, state.cursor);
}

function readAttributeValue(source: string, state: CursorState): string {
  skipAttributeWhitespace(source, state);

  if (source[state.cursor] !== "=") {
    return "";
  }

  state.cursor += 1;
  skipAttributeWhitespace(source, state);

  return (
    readQuotedAttributeValue(source, state) ??
    readUnquotedAttributeValue(source, state)
  );
}

export function parseHtmlAttributes(
  source: string,
  decodeEntities: (value: string) => string,
): Record<string, string> {
  const attributes: Record<string, string> = {};
  const state = { cursor: 0 };

  while (state.cursor < source.length) {
    const name = readAttributeName(source, state);

    if (name) {
      attributes[name] = decodeEntities(readAttributeValue(source, state));
    }
  }

  return attributes;
}
