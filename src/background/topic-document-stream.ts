import { externalRecord } from "../lib/security/external-values.ts";
import { validatedDocumentsRecord } from "./document-validation.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type { ProbedStream } from "./types.ts";

export function documentsOnlyStream(
  topicIndex: number,
  sourceUrl: string,
  documents: TopicCompanionDocuments,
  linkedTitle = "",
): ProbedStream {
  return Object.freeze({
    key: `documents:${topicIndex}`,
    url: "",
    host: "",
    title: "Topic documents",
    sourceUrl,
    kind: "media" as const,
    qualityOptions: Object.freeze([]),
    subtitles: Object.freeze([]),
    detectedAt: Date.now(),
    ...(linkedTitle ? { linkedTitle } : {}),
    documents,
  });
}

export async function extractFrameDocuments(
  tabId: number,
  frameId = 0,
): Promise<TopicCompanionDocuments | undefined> {
  const response = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "extract-topic-documents" }, { frameId })
      .catch(() => null),
  );

  return validatedDocumentsRecord(response?.documents);
}
