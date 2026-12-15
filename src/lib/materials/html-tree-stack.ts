export function currentStackElement<T>(stack: readonly T[]): T {
  const current = stack.at(-1);

  if (!current) {
    throw new Error("HTML parser stack must contain its root element.");
  }

  return current;
}
