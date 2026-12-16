// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiTrackProbe } from "../../../page-track-probe/api-track-probe.ts";
import { createHeadlessTopicProbe } from "../../../page-track-probe/headless-topic-probe.ts";
import { createTopicFileProbe } from "../../../page-track-probe/topic-file-probe.ts";
import type { TopicCompanionDocuments } from "../../../lib/materials/topic-assets.ts";
import type { ObservedState } from "../../../page-track-probe/types.ts";

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

function observedState(): ObservedState {
  return {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "",
    publishedSpaceOutlineFingerprint: "",
    scannedDomProps: false,
    scannedPerformanceResources: true,
    defaultApiEndpointFailed: false,
  };
}

describe("API track probing", () => {
  it("retries authorization failures with credentials and remembers the working mode", async () => {
    const state = observedState();

    const fetchAttempt = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 403, stream: null })
      .mockResolvedValueOnce({ ok: true, status: 200, stream: null })
      .mockResolvedValueOnce({ ok: true, status: 200, stream: null });

    const probe = createApiTrackProbe({
      observedState: state,
      getOrigin: () => location.origin,
      fetchApiTrackWithBackoff: fetchAttempt,
    });

    expect((await probe.probeViaApiTrackEndpoint("12")).ok).toBe(true);
    expect(fetchAttempt.mock.calls[0][1]).toBe("same-origin");
    expect(fetchAttempt.mock.calls[1][1]).toBe("include");
    expect(state.apiTrackTemplate?.withCredentials).toBe(true);
    await probe.probeViaApiTrackEndpoint("13");
    expect(fetchAttempt.mock.calls[2][0]).toContain("/cursos/conteudo/13.json");
    expect(fetchAttempt.mock.calls[2][1]).toBe("include");
  });

  it("stops trying a failed default endpoint and preserves rate-limit retries", async () => {
    const state = observedState();

    const fetchAttempt = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 404, stream: null });

    const probe = createApiTrackProbe({
      observedState: state,
      getOrigin: () => location.origin,
      fetchApiTrackWithBackoff: fetchAttempt,
    });

    await probe.probeViaApiTrackEndpoint("12");
    await probe.probeViaApiTrackEndpoint("13");
    expect(fetchAttempt).toHaveBeenCalledOnce();
    expect(state.defaultApiEndpointFailed).toBe(true);
    state.defaultApiEndpointFailed = false;

    fetchAttempt.mockResolvedValue({
      ok: false,
      status: 429,
      rateLimited: true,
      stream: null,
    });

    await probe.probeViaApiTrackEndpoint("14");
    expect(state.defaultApiEndpointFailed).toBe(false);
  });
});

describe("headless topic routes", () => {
  function createProbe() {
    const dependencies = {
      scanDomPropsOnce: vi.fn(),
      resolveTopicId: () => "12",
      lookupKnownTopic: () => undefined,
      knownTopicsById: new Map(),
      findCachedTopicStream: vi.fn(() => undefined),
      cachedProbeResult: vi.fn(),
      isRateLimited: vi.fn(() => false),
      probeViaApiRouteIfEligible: vi.fn(async () => null),
      resolveCandidatePageUrl: () => "https://course.example/lesson",
      probeViaSpacePostApi: vi.fn(async () => null),
      probeViaGenericTopicApi: vi.fn(async () => null),
      shouldSkipHtmlFallback: vi.fn(() => false),
      probeViaTopicPageHtml: vi.fn(async () => null),
    };

    return {
      ...dependencies,
      probe: createHeadlessTopicProbe(
        dependencies as unknown as Parameters<
          typeof createHeadlessTopicProbe
        >[0],
      ),
    };
  }

  it("tries space posts, generic APIs and HTML in order", async () => {
    const services = createProbe();

    const result = await services.probe.probeSingleTopicHeadless({
      topicIndex: 0,
      id: "12",
      title: "Introduction",
      url: "https://course.example/c/community/post",
    });

    expect(result.checked).toBe(false);
    expect(services.probeViaSpacePostApi).toHaveBeenCalledOnce();
    expect(services.probeViaGenericTopicApi).toHaveBeenCalledOnce();
    expect(services.probeViaTopicPageHtml).toHaveBeenCalledOnce();
  });

  it("stops before network requests when rate limited", async () => {
    const services = createProbe();

    services.isRateLimited.mockReturnValue(true);

    const result = await services.probe.probeSingleTopicHeadless({
      topicIndex: 0,
      id: "12",
      title: "Lesson",
      url: "",
    });

    expect(result.rateLimited).toBe(true);
    expect(services.probeViaApiRouteIfEligible).not.toHaveBeenCalled();
  });
});

describe("topic file probing", () => {
  it("reuses cached documents and rejects invalid topic identifiers", async () => {
    const cache = new Map();
    const fetchResponse = vi.fn();

    const probe = createTopicFileProbe({
      spaceId: () => "42",
      cachedFileAttachmentsByTopicId: cache,
      fetchOriginResponseWithBackoff: fetchResponse,
    });

    const template = {
      url: "https://course.example/internal_api/courses/42/lessons/12",
      topicId: "12",
      sectionId: "1",
      headers: {},
      withCredentials: true,
    };

    const documents = {
      markdown: "Notes",
      images: [],
      pdfs: [],
      diagrams: [],
      slides: [],
    };

    cache.set("12", documents);

    await expect(
      probe.fetchTopicFileAttachments(
        "12",
        "https://course.example/lesson",
        template,
      ),
    ).resolves.toEqual({ documents, rateLimited: false });

    await expect(
      probe.fetchTopicFileAttachments(
        "invalid",
        "https://course.example/lesson",
        template,
      ),
    ).resolves.toEqual({ documents: null, rateLimited: false });

    expect(fetchResponse).not.toHaveBeenCalled();

    expect(
      probe.optionalDocumentsStream("https://course.example/lesson", null),
    ).toBeNull();

    expect(
      probe.documentsOnlyStream("https://course.example/lesson", documents)
        .sourceUrl,
    ).toContain("lesson");
  });

  it("returns a rate-limit result without caching incomplete pages", async () => {
    const cache = new Map();

    const probe = createTopicFileProbe({
      spaceId: () => "42",
      cachedFileAttachmentsByTopicId: cache,
      fetchOriginResponseWithBackoff: async () => ({
        response: null,
        status: 429,
        rateLimited: true,
      }),
    });

    const result = await probe.fetchTopicFileAttachments("12", location.href, {
      url: location.href,
      topicId: "12",
      sectionId: "1",
      headers: {},
      withCredentials: true,
    });

    expect(result.rateLimited).toBe(true);
    expect(cache.size).toBe(0);
  });
});

it("merges paginated topic files and reuses the completed cache", async () => {
  const cache = new Map<string, TopicCompanionDocuments>();

  const fetchResponse = vi.fn(async (url: string) => ({
    status: 200,
    rateLimited: false,
    response: Response.json({
      has_next_page: url.endsWith("page=1"),
      records: [
        {
          filename: url.endsWith("page=1") ? "first.pdf" : "second.pdf",
          content_type: "application/pdf",
          url: url.endsWith("page=1")
            ? "https://files.example/first.pdf"
            : "https://files.example/second.pdf",
        },
      ],
    }),
  }));

  const probe = createTopicFileProbe({
    spaceId: () => "42",
    cachedFileAttachmentsByTopicId: cache,
    fetchOriginResponseWithBackoff: fetchResponse,
  });

  const template = {
    url: location.href,
    topicId: "12",
    sectionId: "1",
    headers: {},
    withCredentials: true,
  };

  const result = await probe.fetchTopicFileAttachments(
    "12",
    location.href,
    template,
  );

  expect(result.documents?.pdfs).toHaveLength(2);
  expect(fetchResponse).toHaveBeenCalledTimes(2);
  await probe.fetchTopicFileAttachments("12", location.href, template);
  expect(fetchResponse).toHaveBeenCalledTimes(2);
});
