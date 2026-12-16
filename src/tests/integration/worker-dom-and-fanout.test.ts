// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachWorkerDomDocuments,
  attachWorkerDomSubtitles,
} from "../../background/worker-tab-probe-dom-attachments.ts";
import { fanoutDistinctUrlWorkers } from "../../background/worker-tab-probe-fanout.ts";
import type { TrackScan, WorkerTabProbe } from "../../background/types.ts";
import { createMediaAuthorizationService } from "../../background/media-authorization.ts";

const probe = {
  scanId: "scan",
  topicIndex: 0,
  workerWindowId: 5,
  trackUrl: "https://course.example/course",
  streamCaptured: true,
  hasSubtitles: false,
  isSidebarButtons: false,
  fanoutStarted: false,
} as WorkerTabProbe;

const scan = {
  topics: [
    {
      url: "https://course.example/first",
      fileTitle: "First",
      folderPath: ["Course"],
    },
    {
      url: "https://course.example/second",
      fileTitle: "Second",
      folderPath: ["Course"],
    },
    {
      url: "https://course.example/third",
      fileTitle: "Third",
      folderPath: ["Course"],
    },
  ],
  discovered: [],
} as unknown as TrackScan;

afterEach(() => vi.unstubAllGlobals());

describe("worker DOM attachments", () => {
  function createServices() {
    const documents = {
      markdown: "Notes",
      images: [],
      pdfs: [],
      diagrams: [],
      slides: [],
    };

    const services = {
      resolveExtraSubtitle: vi.fn(async () => ({
        url: "https://media.example/en.vtt",
        language: "en",
        label: "English",
      })),
      storeProbeSubtitles: vi.fn(async () => {}),
      extractFrameDocuments: vi.fn(async () => documents),
      storeDiscoveredTopic: vi.fn(async () => {}),
      documentsOnlyStream: vi.fn(() => ({ documents })),
      isPresent: (value: unknown) => Boolean(value),
    };

    const sendMessage = vi.fn(async () => ({
      tracks: ["https://media.example/en.vtt"],
    }));

    const get = vi.fn(async () => ({ url: "https://course.example/first" }));

    vi.stubGlobal("chrome", { tabs: { sendMessage, get } });

    return { services, documents, sendMessage, get };
  }

  it("resolves subtitles for captured streams and avoids repeated collection", async () => {
    const { services, sendMessage } = createServices();

    const dependencies = services as unknown as Parameters<
      typeof attachWorkerDomSubtitles
    >[3];

    await attachWorkerDomSubtitles(7, probe, scan, dependencies);

    expect(services.resolveExtraSubtitle).toHaveBeenCalledWith(
      "https://media.example/en.vtt",
      "https://course.example/first",
      "First",
      7,
    );

    expect(services.storeProbeSubtitles).toHaveBeenCalledOnce();

    await attachWorkerDomSubtitles(
      7,
      { ...probe, hasSubtitles: true },
      scan,
      dependencies,
    );

    expect(sendMessage).toHaveBeenCalledOnce();
  });

  it("stores document-only topics and skips topics with existing documents", async () => {
    const { services, documents } = createServices();

    const dependencies = services as unknown as Parameters<
      typeof attachWorkerDomDocuments
    >[3];

    await attachWorkerDomDocuments(7, probe, scan, dependencies);

    expect(services.documentsOnlyStream).toHaveBeenCalledWith(
      0,
      "https://course.example/first",
      documents,
    );

    expect(services.storeDiscoveredTopic).toHaveBeenCalledWith(
      "scan",
      0,
      { documents },
      { rejectDuplicateFromOtherTopic: true },
    );

    const existing = {
      ...scan,
      discovered: [{ topicIndex: 0, documents }],
    } as unknown as TrackScan;

    await attachWorkerDomDocuments(7, probe, existing, dependencies);
    expect(services.extractFrameDocuments).toHaveBeenCalledOnce();
  });

  it("merges DOM documents into a previously discovered stream", async () => {
    const { services, documents } = createServices();

    const existing = {
      ...scan,
      discovered: [{ topicIndex: 0, url: "https://media.example/video.mp4" }],
    } as unknown as TrackScan;

    await attachWorkerDomDocuments(
      7,
      probe,
      existing,
      services as unknown as Parameters<typeof attachWorkerDomDocuments>[3],
    );

    expect(services.storeDiscoveredTopic).toHaveBeenCalledWith(
      "scan",
      0,
      expect.objectContaining({
        documents,
        url: "https://media.example/video.mp4",
      }),
      { rejectDuplicateFromOtherTopic: true },
    );
  });
});

describe("worker fanout", () => {
  it("assigns distinct queues to new tabs and retains failed shards", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ id: 8 })
      .mockRejectedValueOnce(new Error("No tab"));

    const set = vi.fn(async () => {});
    const alarm = vi.fn(async () => {});

    vi.stubGlobal("chrome", {
      tabs: { create },
      storage: { session: { set } },
      alarms: { create: alarm },
    });

    const active = new Map<string, Set<number>>();

    const queue = await fanoutDistinctUrlWorkers(
      active,
      3,
      7,
      probe,
      scan,
      [0, 1, 2],
      { "1": "https://course.example/linked" },
    );

    expect(queue).toEqual([0, 2]);
    expect(active.get("scan")).toEqual(new Set([7, 8]));

    expect(create).toHaveBeenCalledWith({
      windowId: 5,
      url: "https://course.example/linked",
      active: false,
    });

    expect(set).toHaveBeenCalledOnce();
    expect(alarm).toHaveBeenCalledOnce();
  });

  it("keeps sidebar queues on the existing worker", async () => {
    expect(
      await fanoutDistinctUrlWorkers(
        new Map(),
        3,
        7,
        { ...probe, isSidebarButtons: true },
        scan,
        [0, 1],
        {},
      ),
    ).toEqual([0, 1]);
  });
});

describe("media authorization", () => {
  it("validates download targets and replaces session rules", async () => {
    const updateSessionRules = vi.fn(async () => {});

    vi.stubGlobal("chrome", {
      runtime: { id: "a".repeat(32) },
      declarativeNetRequest: { updateSessionRules },
    });

    const service = createMediaAuthorizationService(42);

    expect(service.isSafeDownloadTarget("Course/lesson.mp4")).toBe(true);
    expect(service.isSafeDownloadTarget("../private")).toBe(false);
    expect(service.isSafeDownloadTarget("/absolute")).toBe(false);

    expect(
      service.isAllowedDownloadTargetUrl(
        "https://media.example/video.mp4",
        "https://course.example",
      ),
    ).toBe(true);

    expect(
      service.isAllowedDownloadTargetUrl(
        "javascript:alert(1)",
        "https://course.example",
      ),
    ).toBe(false);

    await service.authorizeDownloadMedia({
      url: "https://media.example/asset/master.m3u8",
      sourceUrl: "https://course.example/c/course",
    });

    expect(updateSessionRules).toHaveBeenCalledWith(
      expect.objectContaining({
        removeRuleIds: [42],
        addRules: expect.any(Array),
      }),
    );

    await service.authorizeDownloadMedia({ url: "invalid" });

    expect(updateSessionRules).toHaveBeenLastCalledWith({
      removeRuleIds: [42],
    });
  });
});
