// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createGenericTopicApiProbe } from "../../page-track-probe/generic-topic-api-probe.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";
import type { ProbedStream } from "../../page-track-probe/types.ts";

function createServices() {
  const cachedStreamsById = new Map<string, ProbedStream>();

  const template = {
    url: "https://training.example/api/1",
    topicId: "1",
    sectionId: "2",
    headers: {},
    withCredentials: true,
  };

  const dependencies: Parameters<typeof createGenericTopicApiProbe>[0] = {
    cachedStreamsById,
    effectiveGenericTopicTemplate: () => template,
    fetchGenericTopicPayload: vi.fn(async () => ({
      rateLimited: false,
      payload: { video_url: "https://media.example/video.mp4" },
    })),
    fetchTopicFileAttachments: vi.fn(async () => ({
      rateLimited: false,
      documents: null,
    })),
    resolveLinkedVideoHeadless: vi.fn(async () => ({
      stream: null,
      fallbackUrl: "",
      rateLimited: false,
    })),
    mergeLinkedStreamDocuments: (_documents, stream) => stream,
    collectSupplementaryLinkedPostUrls: () => [],
    cacheExtractedStream: (id, media, documents, linkedUrls) => {
      const stream = {
        url: "",
        ...media,
        ...(documents ? { documents } : {}),
        linkedUrls,
      };

      cachedStreamsById.set(id, stream);

      return stream;
    },
    collectPayloadLinkedUrls: () => [],
    optionalDocumentsStream: () => null,
    documentsOnlyStream: (sourceUrl, documents) => ({
      url: "",
      mediaUrl: "",
      subtitles: [],
      sourceUrl,
      documents,
    }),
  };

  return { dependencies, cachedStreamsById };
}

describe("generic topic API probing", () => {
  it("caches discovered video and exposes supplementary linked posts", async () => {
    const { dependencies, cachedStreamsById } = createServices();

    const probe = createGenericTopicApiProbe({
      ...dependencies,
      collectSupplementaryLinkedPostUrls: () => [
        "https://training.example/c/community/post",
      ],
    });

    const result = await probe.probeViaGenericTopicApi(
      "1",
      "2",
      "https://training.example/lesson",
    );

    expect(result).toMatchObject({
      checked: false,
      linkedUrls: ["https://training.example/c/community/post"],
    });

    expect(cachedStreamsById.get("1")).toMatchObject({
      mediaUrl: "https://media.example/video.mp4",
    });
  });

  it("returns documents without a video and stops when the API is rate limited", async () => {
    const { dependencies, cachedStreamsById } = createServices();
    const documents = { ...emptyTopicCompanionDocuments(), markdown: "Notes" };

    const probe = createGenericTopicApiProbe({
      ...dependencies,
      fetchGenericTopicPayload: async () => ({
        rateLimited: false,
        payload: { title: "Reading" },
      }),
      fetchTopicFileAttachments: async () => ({
        rateLimited: false,
        documents,
      }),
    });

    expect(
      await probe.probeViaGenericTopicApi(
        "1",
        "2",
        "https://training.example/lesson",
      ),
    ).toMatchObject({ checked: true, stream: { documents } });

    expect(cachedStreamsById.has("1")).toBe(true);

    const limited = createGenericTopicApiProbe({
      ...dependencies,
      fetchGenericTopicPayload: async () => ({
        rateLimited: true,
        payload: null,
      }),
    });

    expect(await limited.probeViaGenericTopicApi("1", "2", "")).toMatchObject({
      rateLimited: true,
      checked: false,
    });
  });
});
