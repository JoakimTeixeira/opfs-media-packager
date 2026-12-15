/**
 * Data received from browser messages, storage, and page scripts. Every
 * value is narrowed before it reaches a domain operation.
 */
// eslint-disable-next-line no-restricted-syntax -- centralized untrusted boundary alias
export type ExternalValue = unknown;

/** Values rejected by JavaScript promises can originate outside TypeScript. */
// eslint-disable-next-line no-restricted-syntax -- JavaScript permits throwing any value
export type ThrownValue = unknown;

export type ExternalRecord = Record<string, ExternalValue>;

/** Returns external text without applying JavaScript's object stringification. */
export function externalString(value: ExternalValue): string {
  return typeof value === "string" ? value : "";
}

/** Narrows an external value to a property record. */
export function externalRecord(value: ExternalValue): ExternalRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ExternalRecord)
    : null;
}

/** Narrows a value to a whole non-negative browser tab identifier. */
export function externalTabId(value: ExternalValue): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}
