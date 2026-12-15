import {
  externalRecord,
  type ExternalRecord,
  type ExternalValue,
} from "../security/external-values.ts";
import {
  sortHlsQualityOptions,
  type VideoQualityOption,
} from "./hls-master.ts";

function progressiveLabel(record: ExternalRecord): string {
  const height = typeof record.height === "number" ? record.height : 0;
  const width = typeof record.width === "number" ? record.width : 0;

  if (height > 0 && width > 0) {
    return `${height}p (${width}×${height})`;
  }

  if (height > 0) {
    return `${height}p`;
  }

  return typeof record.quality === "string" ? record.quality.trim() : "";
}

export function extractProgressiveOptionsFromFiles(
  filesRecord: ExternalRecord | null,
  baseUrl: string,
  resolveUrl: (value: ExternalValue, baseUrl: string) => string,
): readonly VideoQualityOption[] {
  const rawList = filesRecord?.progressive;

  if (!Array.isArray(rawList)) {
    return Object.freeze([]);
  }

  const options: VideoQualityOption[] = [];
  const seenLabels = new Set<string>();

  for (const entry of rawList) {
    const record = externalRecord(entry);

    if (!record) {
      continue;
    }

    const url = resolveUrl(record.url, baseUrl);
    const label = progressiveLabel(record);

    if (!url || !label || seenLabels.has(label.toLowerCase())) {
      continue;
    }

    seenLabels.add(label.toLowerCase());
    options.push(Object.freeze({ url, label }));
  }

  return Object.freeze(sortHlsQualityOptions(options));
}
