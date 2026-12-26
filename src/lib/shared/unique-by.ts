/** Keeps the first value for each key, preserving the original order. */
export function uniqueBy<Value, Key>(
  values: readonly Value[],
  keyFor: (value: Value) => Key,
): Value[] {
  const seen = new Set<Key>();
  const result: Value[] = [];

  for (const value of values) {
    const key = keyFor(value);

    if (!seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
  }

  return result;
}
