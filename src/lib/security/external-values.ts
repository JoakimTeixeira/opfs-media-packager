/**
 * Data received from browser messages, storage, and page scripts. Every
 * value is narrowed before it reaches a domain operation.
 */
export type ExternalRecord = Record<string, unknown>;

/** Returns external text without applying JavaScript's object stringification. */
export function externalString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Narrows an external value to a property record. */
export function externalRecord(value: unknown): ExternalRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ExternalRecord)
    : null;
}

/** Narrows a value to a whole non-negative browser tab identifier. */
export function externalTabId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}
